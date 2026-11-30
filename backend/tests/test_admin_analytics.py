
"""Dedicated Admin Analytics tests using an isolated SQLite database."""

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

ENDPOINT = "/api/admin/analytics"


class AnalyticsTestConfig:
    TESTING = True
    SECRET_KEY = "isolated-analytics-test-secret"
    JWT_SECRET_KEY = "isolated-analytics-jwt-secret-at-least-32-bytes"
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


def create_user(role):
    user = User(
        email=f"{role}@analytics.example.test",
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
    admin = create_user("admin")
    contractor_user = create_user("contractor")
    worker_user = create_user("worker")

    painter = Skill(name="Painter")
    plumber = Skill(name="Plumber")
    carpenter = Skill(name="Carpenter")

    db.session.add_all([painter, plumber, carpenter])
    db.session.flush()

    contractor = ContractorProfile(
        user_id=contractor_user.id,
        company_name="Analytics Construction",
        contact_person="Test Contractor",
        phone="9000000001",
    )

    worker = WorkerProfile(
        user_id=worker_user.id,
        full_name="Analytics Worker",
        phone="9000000000",
        verification_status="verified",
        latitude=12.9716,
        longitude=77.5946,
        expected_wage=500,
        experience_years=2,
        area_text="Bengaluru",
    )

    worker.skills.append(painter)

    db.session.add_all([contractor, worker])
    db.session.flush()

    now = datetime.now(timezone.utc).replace(tzinfo=None)

    def make_job(skill, wage, positions, area, status, age):
        job = Job(
            contractor_id=contractor.id,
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
        painter, 500, 2, "Bengaluru", "POSTED", 1
    )

    make_job(
        painter, 700, 1, "Bengaluru", "COMPLETED", 2
    )

    make_job(
        plumber, 900, 3, "Mysuru", "CANCELLED", 60
    )

    application = JobApplication(
        job_id=first.id,
        worker_id=worker.id,
        status="PENDING",
        match_score=80,
        score_breakdown={},
    )

    db.session.add(application)
    db.session.commit()

    return {
        "admin": admin,
        "contractor": contractor_user,
        "worker": worker_user,
        "painter": painter,
        "plumber": plumber,
        "carpenter": carpenter,
    }


def get_analytics(client, records, params=None):
    response = client.get(
        ENDPOINT,
        headers=headers(records["admin"]),
        query_string=params or {},
    )

    assert response.status_code == 200, response.get_json()
    return response.get_json()


# 1. Authentication and authorization

def test_unauthenticated_access(client):
    assert client.get(ENDPOINT).status_code == 401


@pytest.mark.parametrize("role", ["worker", "contractor"])
def test_non_admin_access_denied(client, records, role):
    response = client.get(
        ENDPOINT,
        headers=headers(records[role]),
    )
    assert response.status_code == 403


def test_admin_access(client, records):
    result = get_analytics(client, records)
    assert "platform_kpis" in result
    assert "job_kpis" in result


# 2. KPI accuracy

def test_platform_kpis(client, records):
    result = get_analytics(client, records)["platform_kpis"]

    assert result["total_workers"] == 1
    assert result["verified_workers"] == 1
    assert result["verification_rate"] == 100
    assert result["total_contractors"] == 1
    assert result["active_contractors"] == 1


def test_job_kpis(client, records):
    result = get_analytics(client, records)["job_kpis"]

    assert result["total_jobs"] == 3
    assert result["active_jobs"] == 1
    assert result["completed_jobs"] == 1
    assert result["cancelled_jobs"] == 1
    assert result["total_positions"] == 6
    assert result["total_applications"] == 1
    assert result["average_match_score"] == 80


# 3. Filter accuracy

def test_skill_filter(client, records):
    result = get_analytics(
        client, records,
        {"skill_id": records["painter"].id},
    )

    assert result["job_kpis"]["total_jobs"] == 2
    assert result["job_kpis"]["total_positions"] == 3


def test_location_filter(client, records):
    result = get_analytics(
        client, records, {"location": "Bengaluru"}
    )

    assert result["job_kpis"]["total_jobs"] == 2


def test_location_case_insensitive(client, records):
    result = get_analytics(
        client, records, {"location": "bengaluru"}
    )

    assert result["job_kpis"]["total_jobs"] == 2


def test_date_filter(client, records):
    result = get_analytics(client, records, {"days": 30})

    assert result["job_kpis"]["total_jobs"] == 2


def test_combined_filters(client, records):
    result = get_analytics(
        client,
        records,
        {
            "days": 30,
            "skill_id": records["painter"].id,
            "location": "Bengaluru",
        },
    )

    assert result["job_kpis"]["total_jobs"] == 2


def test_global_kpis_unaffected_by_filters(client, records):
    original = get_analytics(client, records)

    filtered = get_analytics(
        client, records,
        {"skill_id": records["carpenter"].id},
    )

    assert original["platform_kpis"] == filtered["platform_kpis"]


# 4. Empty results

def test_empty_filter_results(client, records):
    result = get_analytics(
        client, records,
        {"skill_id": records["carpenter"].id},
    )

    assert result["job_kpis"]["total_jobs"] == 0
    assert result["job_kpis"]["total_positions"] == 0
    assert result["job_kpis"]["total_applications"] == 0
    assert result["wage_analysis"] == []


# 5. Invalid filters

@pytest.mark.parametrize(
    "params",
    [
        {"days": -1},
        {"days": 15},
        {"days": "invalid"},
        {"skill_id": -1},
        {"skill_id": 0},
        {"skill_id": "invalid"},
        {"location": "x" * 201},
    ],
)
def test_invalid_filters(client, records, params):
    response = client.get(
        ENDPOINT,
        headers=headers(records["admin"]),
        query_string=params,
    )

    assert response.status_code == 400


# 6. Distribution accuracy

def test_job_status_distribution(client, records):
    result = get_analytics(client, records)

    counts = {
        item["status"]: item["count"]
        for item in result["job_status_distribution"]
    }

    assert counts["POSTED"] == 1
    assert counts["COMPLETED"] == 1
    assert counts["CANCELLED"] == 1
    assert sum(counts.values()) == 3


def test_application_distribution(client, records):
    result = get_analytics(client, records)

    counts = {
        item["status"]: item["count"]
        for item in result["application_distribution"]
    }

    assert counts["PENDING"] == 1
    assert sum(counts.values()) == 1


def test_skill_demand(client, records):
    result = get_analytics(client, records)

    demand = {
        item["skill"]: item
        for item in result["skill_demand"]
    }

    assert demand["Painter"]["jobs"] == 2
    assert demand["Painter"]["workers_required"] == 3
    assert demand["Plumber"]["jobs"] == 1


# 7. Wage accuracy

def test_wage_calculations(client, records):
    result = get_analytics(client, records)

    wages = {
        item["skill"]: item
        for item in result["wage_analysis"]
    }

    painter = wages["Painter"]

    assert painter["minimum_wage"] == 500
    assert painter["maximum_wage"] == 700
    assert painter["average_wage"] == 600
    assert painter["sample_size"] == 2


# 8. Monthly trends

def test_monthly_trends(client, records):
    result = get_analytics(client, records)

    assert sum(
        item["jobs_posted"]
        for item in result["job_trends"]
    ) == 3


# 9. Read-only behaviour

def test_analytics_does_not_modify_records(client, records):
    models = [
        User,
        WorkerProfile,
        ContractorProfile,
        Skill,
        Job,
        JobApplication,
    ]

    def snapshot():
        return {
            model.__name__: [
                {
                    column.name: getattr(row, column.name)
                    for column in model.__table__.columns
                }
                for row in model.query.order_by(model.id).all()
            ]
            for model in models
        }

    before = snapshot()

    get_analytics(client, records)
    get_analytics(client, records, {"days": 30})

    db.session.expire_all()

    assert snapshot() == before
