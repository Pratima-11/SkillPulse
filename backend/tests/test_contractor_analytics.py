
"""Contractor Analytics tests using isolated SQLite records."""

from datetime import date, datetime, timedelta, timezone

import pytest
from flask_jwt_extended import create_access_token

from app import create_app
from app.extensions import db
from models import (
    User,
    WorkerProfile,
    ContractorProfile,
    Skill,
    Job,
    JobApplication,
)
from models.replacement_invitation import ReplacementInvitation


ENDPOINT = "/api/contractor/analytics"


class AnalyticsTestConfig:
    TESTING = True
    SECRET_KEY = "isolated-contractor-test-secret"
    JWT_SECRET_KEY = "isolated-contractor-jwt-secret-at-least-32-bytes"
    SQLALCHEMY_DATABASE_URI = "sqlite://"
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {}


@pytest.fixture
def app():
    app = create_app(AnalyticsTestConfig)

    with app.app_context():
        assert db.engine.url.get_backend_name() == "sqlite"
        assert db.engine.url.database in (None, "", ":memory:")

        db.create_all()

        try:
            yield app
        finally:
            db.session.remove()
            db.drop_all()


@pytest.fixture
def client(app):
    return app.test_client()


def create_user(name, role):
    user = User(
        email=f"{name}@analytics.example.test",
        role=role,
        password_hash="unused-test-hash",
        is_active=True,
    )
    db.session.add(user)
    db.session.flush()
    return user


def headers(user):
    token = create_access_token(
        identity=str(user.id),
        additional_claims={"role": user.role},
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def records(app):
    admin = create_user("admin", "admin")
    owner = create_user("owner", "contractor")
    other = create_user("other", "contractor")
    worker_user = create_user("worker", "worker")

    painter = Skill(name="Painter")
    plumber = Skill(name="Plumber")
    mason = Skill(name="Mason")

    db.session.add_all([painter, plumber, mason])
    db.session.flush()

    contractor = ContractorProfile(
        user_id=owner.id,
        company_name="Test Construction",
        contact_person="Contractor One",
        phone="9000000001",
    )

    other_contractor = ContractorProfile(
        user_id=other.id,
        company_name="Other Construction",
        contact_person="Contractor Two",
        phone="9000000002",
    )

    worker = WorkerProfile(
        user_id=worker_user.id,
        full_name="Test Worker",
        phone="9000000000",
        verification_status="verified",
        latitude=12.9716,
        longitude=77.5946,
        expected_wage=500,
        experience_years=2,
        area_text="Bengaluru",
    )

    worker.skills.append(painter)

    db.session.add_all([
        contractor,
        other_contractor,
        worker,
    ])
    db.session.flush()

    now = datetime.now(timezone.utc).replace(tzinfo=None)

    def make_job(profile, skill, wage, positions, area, status, age):
        job = Job(
            contractor_id=profile.id,
            skill_id=skill.id,
            job_date=date.today() + timedelta(days=1),
            latitude=12.9716,
            longitude=77.5946,
            wage=wage,
            min_experience=1,
            workers_required=positions,
            status=status,
            area_text=area,
            created_at=now - timedelta(days=age),
        )

        db.session.add(job)
        db.session.flush()
        return job

    first = make_job(
        contractor, painter, 500, 2,
        "Bengaluru", "POSTED", 1
    )

    second = make_job(
        contractor, painter, 700, 1,
        "Bengaluru", "COMPLETED", 2
    )

    make_job(
        contractor, plumber, 900, 3,
        "Mysuru", "CANCELLED", 60
    )

    other_job = make_job(
        other_contractor, mason, 2000, 10,
        "Chennai", "POSTED", 1
    )

    def make_application(job, status, score):
        application = JobApplication(
            job_id=job.id,
            worker_id=worker.id,
            status=status,
            match_score=score,
            score_breakdown={},
        )
        db.session.add(application)

    make_application(first, "PENDING", 80)
    make_application(second, "COMPLETED", 90)
    make_application(other_job, "PENDING", 100)

    invitation = ReplacementInvitation(
        job_id=first.id,
        worker_id=worker.id,
        contractor_id=contractor.id,
        status="ACCEPTED",
        match_score=80,
        score_breakdown={},
        expires_at=now + timedelta(days=1),
    )

    other_invitation = ReplacementInvitation(
        job_id=other_job.id,
        worker_id=worker.id,
        contractor_id=other_contractor.id,
        status="PENDING",
        match_score=100,
        score_breakdown={},
        expires_at=now + timedelta(days=1),
    )

    db.session.add_all([
        invitation,
        other_invitation,
    ])
    db.session.commit()

    return {
        "admin": admin,
        "owner": owner,
        "other": other,
        "worker": worker_user,
        "contractor": contractor,
        "other_contractor": other_contractor,
        "painter": painter,
        "plumber": plumber,
        "mason": mason,
    }


def get_analytics(client, records, params=None, account="owner"):
    response = client.get(
        ENDPOINT,
        headers=headers(records[account]),
        query_string=params or {},
    )

    assert response.status_code == 200, response.get_json()
    return response.get_json()


# Authentication and authorization

def test_unauthenticated_access(client):
    assert client.get(ENDPOINT).status_code == 401


@pytest.mark.parametrize("account", ["admin", "worker"])
def test_wrong_role(client, records, account):
    response = client.get(
        ENDPOINT,
        headers=headers(records[account]),
    )
    assert response.status_code == 403


def test_contractor_access(client, records):
    data = get_analytics(client, records)
    assert "job_kpis" in data
    assert "recruitment_kpis" in data
    assert "wage_kpis" in data
    assert "replacement_kpis" in data


# Contractor data isolation

def test_own_jobs_only(client, records):
    data = get_analytics(client, records)
    assert data["job_kpis"]["total_jobs"] == 3


def test_other_contractor_jobs(client, records):
    data = get_analytics(client, records, account="other")
    assert data["job_kpis"]["total_jobs"] == 1
    assert data["job_kpis"]["total_positions"] == 10


def test_contractor_id_injection(client, records):
    original = get_analytics(client, records)

    attempted = get_analytics(
        client,
        records,
        {"contractor_id": records["other_contractor"].id},
    )

    assert attempted == original


def test_application_isolation(client, records):
    data = get_analytics(client, records)
    assert data["job_kpis"]["total_applications"] == 2


def test_replacement_isolation(client, records):
    data = get_analytics(client, records)
    assert data["replacement_kpis"]["total_invitations"] == 1


# KPI accuracy

def test_job_kpis(client, records):
    jobs = get_analytics(client, records)["job_kpis"]

    assert jobs["total_jobs"] == 3
    assert jobs["active_jobs"] == 1
    assert jobs["completed_jobs"] == 1
    assert jobs["cancelled_jobs"] == 1
    assert jobs["total_positions"] == 6


def test_job_rates(client, records):
    jobs = get_analytics(client, records)["job_kpis"]

    assert jobs["completion_rate"] == pytest.approx(33.33)
    assert jobs["cancellation_rate"] == pytest.approx(33.33)


def test_average_match_score(client, records):
    jobs = get_analytics(client, records)["job_kpis"]
    assert jobs["average_match_score"] == 85


def test_recruitment_kpis(client, records):
    recruitment = get_analytics(
        client, records
    )["recruitment_kpis"]

    assert recruitment["pending_applications"] == 1
    assert recruitment["completed_assignments"] == 1
    assert recruitment["unique_applicants"] == 1
    assert recruitment["successful_applications"] == 1
    assert recruitment["recruitment_success_rate"] == 50


def test_average_offered_wage(client, records):
    wages = get_analytics(client, records)["wage_kpis"]
    assert wages["average_offered_wage"] == 700


def test_estimated_wage_budget(client, records):
    wages = get_analytics(client, records)["wage_kpis"]

    # (500 * 2) + (700 * 1)
    # Cancelled job excluded.
    assert wages["estimated_wage_commitment"] == 1700


def test_replacement_kpis(client, records):
    replacement = get_analytics(
        client, records
    )["replacement_kpis"]

    assert replacement["total_invitations"] == 1
    assert replacement["accepted_invitations"] == 1
    assert replacement["pending_invitations"] == 0
    assert replacement["acceptance_rate"] == 100


def test_no_ratings(client, records):
    ratings = get_analytics(client, records)["rating_kpis"]

    assert ratings["total_ratings"] == 0
    assert ratings["average_rating"] is None


# Analytics breakdowns

def test_job_status_distribution(client, records):
    data = get_analytics(client, records)

    counts = {
        row["status"]: row["count"]
        for row in data["job_status_distribution"]
    }

    assert counts["POSTED"] == 1
    assert counts["COMPLETED"] == 1
    assert counts["CANCELLED"] == 1
    assert sum(counts.values()) == 3


def test_application_distribution(client, records):
    data = get_analytics(client, records)

    counts = {
        row["status"]: row["count"]
        for row in data["application_distribution"]
    }

    assert counts["PENDING"] == 1
    assert counts["COMPLETED"] == 1
    assert sum(counts.values()) == 2


def test_skill_demand(client, records):
    data = get_analytics(client, records)

    skills = {
        row["skill"]: row
        for row in data["skill_demand"]
    }

    assert skills["Painter"]["jobs"] == 2
    assert skills["Painter"]["workers_required"] == 3
    assert skills["Plumber"]["jobs"] == 1
    assert "Mason" not in skills


def test_wage_analysis(client, records):
    data = get_analytics(client, records)

    wages = {
        row["skill"]: row
        for row in data["wage_analysis"]
    }

    assert wages["Painter"]["average_wage"] == 600
    assert wages["Painter"]["minimum_wage"] == 500
    assert wages["Painter"]["maximum_wage"] == 700
    assert wages["Painter"]["sample_size"] == 2


def test_location_demand(client, records):
    data = get_analytics(client, records)

    locations = {
        row["location"]: row
        for row in data["location_demand"]
    }

    assert locations["bengaluru"]["jobs"] == 2
    assert locations["mysuru"]["jobs"] == 1
    assert "chennai" not in locations


def test_monthly_trends(client, records):
    data = get_analytics(client, records)

    assert sum(
        row["jobs_posted"]
        for row in data["job_trends"]
    ) == 3


# Filters

def test_date_filter(client, records):
    data = get_analytics(client, records, {"days": 7})
    assert data["job_kpis"]["total_jobs"] == 2


def test_skill_filter(client, records):
    data = get_analytics(
        client,
        records,
        {"skill_id": records["painter"].id},
    )

    assert data["job_kpis"]["total_jobs"] == 2


def test_location_filter(client, records):
    data = get_analytics(
        client,
        records,
        {"location": " BENGALURU "},
    )

    assert data["job_kpis"]["total_jobs"] == 2


def test_combined_filters(client, records):
    data = get_analytics(
        client,
        records,
        {
            "days": 7,
            "skill_id": records["painter"].id,
            "location": "Bengaluru",
        },
    )

    assert data["job_kpis"]["total_jobs"] == 2
    assert data["job_kpis"]["total_applications"] == 2


def test_filter_options_isolation(client, records):
    filters = get_analytics(client, records)["filters"]

    names = {
        row["name"]
        for row in filters["available_skills"]
    }

    assert names == {"Painter", "Plumber"}
    assert set(filters["available_locations"]) == {
        "bengaluru", "mysuru"
    }


def test_empty_results(client, records):
    data = get_analytics(
        client,
        records,
        {"location": "Nonexistent Location"},
    )

    assert data["job_kpis"]["total_jobs"] == 0
    assert data["job_kpis"]["total_applications"] == 0
    assert data["job_kpis"]["completion_rate"] is None
    assert data["wage_kpis"]["average_offered_wage"] is None
    assert data["wage_kpis"]["estimated_wage_commitment"] == 0


@pytest.mark.parametrize("days", [0, 7, 30, 90, 180, 365])
def test_valid_date_ranges(client, records, days):
    get_analytics(client, records, {"days": days})


@pytest.mark.parametrize(
    "params",
    [
        {"days": -1},
        {"days": 15},
        {"days": "invalid"},
        {"skill_id": 0},
        {"skill_id": -1},
        {"skill_id": "invalid"},
        {"location": "x" * 201},
    ],
)
def test_invalid_filters(client, records, params):
    response = client.get(
        ENDPOINT,
        headers=headers(records["owner"]),
        query_string=params,
    )

    assert response.status_code == 400


# Read-only behaviour

def test_analytics_is_read_only(client, records):
    def snapshot():
        return {
            "jobs": [
                (j.id, j.status, j.wage, j.workers_required)
                for j in Job.query.order_by(Job.id).all()
            ],
            "applications": [
                (a.id, a.status, a.match_score)
                for a in JobApplication.query.order_by(
                    JobApplication.id
                ).all()
            ],
            "invitations": [
                (i.id, i.status)
                for i in ReplacementInvitation.query.order_by(
                    ReplacementInvitation.id
                ).all()
            ],
        }

    before = snapshot()

    get_analytics(client, records)
    get_analytics(client, records, {"days": 7})
    get_analytics(client, records, account="other")

    db.session.expire_all()

    assert snapshot() == before
