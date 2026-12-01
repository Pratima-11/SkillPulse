"""
Automated tests for SkillPulse Worker Analytics.

Uses an isolated in-memory SQLite database.
Does not modify the actual SkillPulse MySQL database.
"""

from datetime import date, datetime, timedelta, timezone

import pytest
from flask_jwt_extended import create_access_token

from app import create_app
from app.extensions import db

from models.user import User
from models.worker_profile import WorkerProfile
from models.contractor_profile import ContractorProfile
from models.skill import Skill
from models.job import Job
from models.job_application import JobApplication
from models.rating import Rating
from models.availability import Availability
from models.replacement_invitation import ReplacementInvitation


ENDPOINT = "/api/worker/analytics"


# =========================================================
# ISOLATED TEST CONFIGURATION
# =========================================================

class TestConfig:
    TESTING = True

    SECRET_KEY = "isolated-worker-analytics-test-secret"

    JWT_SECRET_KEY = (
        "isolated-worker-analytics-jwt-secret-key"
    )

    SQLALCHEMY_DATABASE_URI = "sqlite://"

    SQLALCHEMY_TRACK_MODIFICATIONS = False

    SQLALCHEMY_ENGINE_OPTIONS = {}


@pytest.fixture
def app():
    application = create_app(TestConfig)

    with application.app_context():

        # Safety checks before any database operation.
        assert db.engine.url.get_backend_name() == "sqlite"

        assert db.engine.url.database in (
            None,
            "",
            ":memory:",
        )

        db.create_all()

        try:
            yield application
        finally:
            db.session.remove()
            db.drop_all()


@pytest.fixture
def client(app):
    return app.test_client()


# =========================================================
# TEST DATA HELPERS
# =========================================================

def create_user(role, name):

    user = User(
        email=f"{name}@example.com",
        password_hash="test-password-hash",
        role=role,
        is_active=True,
    )

    db.session.add(user)
    db.session.flush()

    return user


def auth_headers(user):

    token = create_access_token(
        identity=str(user.id),
        additional_claims={
            "role": user.role,
        },
    )

    return {
        "Authorization": f"Bearer {token}"
    }


def create_worker(user, name, skill):

    worker = WorkerProfile(
        user_id=user.id,
        full_name=name,
        phone="9999999999",
        latitude=12.9716,
        longitude=77.5946,
        area_text="Bengaluru",
        expected_wage=600,
        experience_years=3,
        verification_status="verified",
        reliability_score=0.85,
        jobs_accepted=5,
        jobs_completed=3,
        jobs_cancelled=1,
    )

    worker.skills.append(skill)

    db.session.add(worker)
    db.session.flush()

    return worker


# =========================================================
# TEST RECORDS
# =========================================================

@pytest.fixture
def records(app):

    today = date.today()

    now = datetime.now(
        timezone.utc
    ).replace(tzinfo=None)

    worker_user = create_user(
        "worker", "worker_one"
    )

    other_worker_user = create_user(
        "worker", "worker_two"
    )

    empty_worker_user = create_user(
        "worker", "worker_empty"
    )

    admin_user = create_user(
        "admin", "admin"
    )

    contractor_user = create_user(
        "contractor", "contractor"
    )

    painter = Skill(name="Painter")
    plumber = Skill(name="Plumber")
    mason = Skill(name="Mason")

    db.session.add_all([
        painter,
        plumber,
        mason,
    ])

    db.session.flush()

    worker = create_worker(
        worker_user,
        "Worker One",
        painter,
    )

    other_worker = create_worker(
        other_worker_user,
        "Worker Two",
        mason,
    )

    empty_worker = create_worker(
        empty_worker_user,
        "Empty Worker",
        plumber,
    )

    contractor = ContractorProfile(
        user_id=contractor_user.id,
        company_name="Test Construction",
        contact_person="Test Contractor",
        phone="9999999998",
        area_text="Bengaluru",
        latitude=12.9716,
        longitude=77.5946,
    )

    db.session.add(contractor)
    db.session.flush()

    def make_job(
        skill,
        wage,
        location,
        status,
        age,
    ):

        job = Job(
            contractor_id=contractor.id,
            skill_id=skill.id,
            workers_required=1,
            job_date=today - timedelta(days=age),
            latitude=12.9716,
            longitude=77.5946,
            area_text=location,
            wage=wage,
            status=status,
            created_at=now - timedelta(days=age),
        )

        db.session.add(job)
        db.session.flush()

        return job

    job1 = make_job(
        painter, 500, "Bengaluru", "POSTED", 1
    )

    job2 = make_job(
        painter, 700, "Bengaluru", "COMPLETED", 2
    )

    job3 = make_job(
        plumber, 900, "Mysuru", "CANCELLED", 60
    )

    job4 = make_job(
        mason, 2000, "Chennai", "COMPLETED", 1
    )

    job5 = make_job(
        painter, 800, "Bengaluru", "CONFIRMED", 3
    )

    def make_application(
        job,
        owner,
        status,
        score,
        age,
    ):

        application = JobApplication(
            job_id=job.id,
            worker_id=owner.id,
            status=status,
            match_score=score,
            applied_at=now - timedelta(days=age),
        )

        db.session.add(application)
        db.session.flush()

        return application

    app1 = make_application(
        job1, worker, "PENDING", 80, 1
    )

    app2 = make_application(
        job2, worker, "COMPLETED", 90, 2
    )

    app3 = make_application(
        job3, worker, "CANCELLED", 60, 60
    )

    app4 = make_application(
        job4, other_worker, "COMPLETED", 100, 1
    )

    app5 = make_application(
        job5, worker, "CONFIRMED", 90, 3
    )

    # Ratings belonging to different workers.

    db.session.add_all([
        Rating(
            job_application_id=app2.id,
            rating_value=5,
            comment="Excellent work",
        ),
        Rating(
            job_application_id=app4.id,
            rating_value=1,
            comment="Other worker rating",
        ),
    ])

    # Availability:
    # Today, yesterday, six days ago, seven days ago,
    # sixty days ago, tomorrow and a future date.

    availability_data = [
        (0, True),
        (-1, False),
        (-6, True),
        (-7, True),
        (-60, False),
        (1, True),
        (5, False),
    ]

    for offset, available in availability_data:

        db.session.add(
            Availability(
                worker_id=worker.id,
                available_date=(
                    today + timedelta(days=offset)
                ),
                is_available=available,
            )
        )

    db.session.add(
        Availability(
            worker_id=other_worker.id,
            available_date=today,
            is_available=False,
        )
    )

    # Replacement invitations.

    db.session.add_all([
        ReplacementInvitation(
            job_id=job2.id,
            worker_id=worker.id,
            contractor_id=contractor.id,
            status="ACCEPTED",
            match_score=90,
            created_at=now - timedelta(days=2),
            responded_at=now - timedelta(days=2),
            expires_at=now - timedelta(days=1),
        ),
        ReplacementInvitation(
            job_id=job1.id,
            worker_id=worker.id,
            contractor_id=contractor.id,
            status="PENDING",
            match_score=80,
            created_at=now,
            expires_at=now + timedelta(days=1),
        ),
        ReplacementInvitation(
            job_id=job4.id,
            worker_id=other_worker.id,
            contractor_id=contractor.id,
            status="ACCEPTED",
            match_score=100,
            created_at=now,
        ),
    ])

    db.session.commit()

    return {
        "worker_user": worker_user,
        "other_worker_user": other_worker_user,
        "empty_worker_user": empty_worker_user,
        "admin_user": admin_user,
        "contractor_user": contractor_user,
        "worker": worker,
        "other_worker": other_worker,
        "empty_worker": empty_worker,
        "painter": painter,
        "plumber": plumber,
        "mason": mason,
    }


@pytest.fixture
def analytics(client, records):

    response = client.get(
        ENDPOINT,
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    return response.get_json()


# =========================================================
# 1. AUTHENTICATION AND AUTHORIZATION
# =========================================================

def test_unauthenticated_access(client):

    response = client.get(ENDPOINT)

    assert response.status_code == 401


def test_worker_access(client, records):

    response = client.get(
        ENDPOINT,
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200


@pytest.mark.parametrize(
    "role",
    ["admin_user", "contractor_user"],
)
def test_other_roles_forbidden(
    client, records, role
):

    response = client.get(
        ENDPOINT,
        headers=auth_headers(records[role]),
    )

    assert response.status_code == 403


def test_missing_worker_profile(client, records):

    user = create_user(
        "worker", "missing_profile"
    )

    db.session.commit()

    response = client.get(
        ENDPOINT,
        headers=auth_headers(user),
    )

    assert response.status_code == 404


# =========================================================
# 2. RESPONSE STRUCTURE
# =========================================================

def test_response_structure(analytics):

    expected_keys = {
        "profile_kpis",
        "application_kpis",
        "wage_kpis",
        "rating_kpis",
        "availability_kpis",
        "replacement_kpis",
        "application_distribution",
        "skill_analysis",
        "location_analysis",
        "application_trends",
        "completed_work_trends",
        "rating_distribution",
        "availability_distribution",
        "replacement_distribution",
        "filters",
    }

    assert expected_keys.issubset(
        analytics.keys()
    )


# =========================================================
# 3. WORKER DATA ISOLATION
# =========================================================

def test_own_applications_only(analytics):

    assert (
        analytics["application_kpis"]
        ["total_applications"] == 4
    )


def test_other_worker_has_separate_data(
    client, records
):

    response = client.get(
        ENDPOINT,
        headers=auth_headers(
            records["other_worker_user"]
        ),
    )

    assert response.status_code == 200

    data = response.get_json()

    assert (
        data["application_kpis"]
        ["total_applications"] == 1
    )

    assert (
        data["wage_kpis"]
        ["estimated_completed_earnings"] == 2000
    )


def test_worker_id_parameter_cannot_override_identity(
    client, records, analytics
):

    response = client.get(
        ENDPOINT,
        query_string={
            "worker_id": records["other_worker"].id
        },
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    assert response.get_json() == analytics


# =========================================================
# 4. PROFILE ANALYTICS
# =========================================================

def test_profile_reliability(analytics):

    assert (
        analytics["profile_kpis"]
        ["reliability_score"] == 85
    )


def test_profile_verification(analytics):

    assert (
        analytics["profile_kpis"]
        ["verification_status"] == "verified"
    )


def test_profile_expected_wage(analytics):

    assert (
        analytics["profile_kpis"]
        ["expected_wage"] == 600
    )


def test_profile_experience(analytics):

    assert (
        analytics["profile_kpis"]
        ["experience_years"] == 3
    )


def test_registered_skills(analytics):

    profile = analytics["profile_kpis"]

    assert profile["registered_skills"] == 1

    assert profile["skills"] == ["Painter"]


def test_lifetime_profile_counters(analytics):

    profile = analytics["profile_kpis"]

    assert profile["lifetime_jobs_accepted"] == 5
    assert profile["lifetime_jobs_completed"] == 3
    assert profile["lifetime_jobs_cancelled"] == 1


# =========================================================
# 5. APPLICATION ANALYTICS
# =========================================================

def test_application_status_counts(analytics):

    data = analytics["application_kpis"]

    assert data["total_applications"] == 4
    assert data["pending_applications"] == 1
    assert data["selected_applications"] == 0
    assert data["confirmed_assignments"] == 1
    assert data["completed_assignments"] == 1
    assert data["rejected_applications"] == 0
    assert data["cancelled_applications"] == 1


def test_active_assignments(analytics):

    assert (
        analytics["application_kpis"]
        ["active_assignments"] == 1
    )


def test_successful_applications(analytics):

    assert (
        analytics["application_kpis"]
        ["successful_applications"] == 2
    )


def test_selection_rate(analytics):

    assert (
        analytics["application_kpis"]
        ["selection_rate"] == 50
    )


def test_completion_rate(analytics):

    assert (
        analytics["application_kpis"]
        ["completion_rate"] == 25
    )


def test_average_match_score(analytics):

    assert (
        analytics["application_kpis"]
        ["average_match_score"] == 80
    )


def test_application_distribution(analytics):

    distribution = {
        item["status"]: item["count"]
        for item in analytics[
            "application_distribution"
        ]
    }

    assert distribution["PENDING"] == 1
    assert distribution["CONFIRMED"] == 1
    assert distribution["COMPLETED"] == 1
    assert distribution["CANCELLED"] == 1

    assert sum(distribution.values()) == 4


# =========================================================
# 6. WAGE ANALYTICS
# =========================================================

def test_average_offered_wage(analytics):

    assert (
        analytics["wage_kpis"]
        ["average_offered_wage"] == 725
    )


def test_minimum_maximum_wage(analytics):

    wages = analytics["wage_kpis"]

    assert wages["minimum_offered_wage"] == 500
    assert wages["maximum_offered_wage"] == 900


def test_estimated_completed_earnings(analytics):

    assert (
        analytics["wage_kpis"]
        ["estimated_completed_earnings"] == 700
    )


def test_average_completed_job_wage(analytics):

    assert (
        analytics["wage_kpis"]
        ["average_completed_job_wage"] == 700
    )


# =========================================================
# 7. SKILL AND LOCATION ANALYTICS
# =========================================================

def test_skill_analysis(analytics):

    skills = {
        item["skill"]: item
        for item in analytics["skill_analysis"]
    }

    assert skills["Painter"]["applications"] == 3

    assert (
        skills["Painter"]
        ["completed_assignments"] == 1
    )

    assert skills["Plumber"]["applications"] == 1

    assert "Mason" not in skills


def test_skill_earnings(analytics):

    skills = {
        item["skill"]: item
        for item in analytics["skill_analysis"]
    }

    assert (
        skills["Painter"]
        ["estimated_earnings"] == 700
    )

    assert (
        skills["Plumber"]
        ["estimated_earnings"] == 0
    )


def test_location_analysis(analytics):

    locations = {
        item["location"]: item
        for item in analytics["location_analysis"]
    }

    assert locations["bengaluru"]["applications"] == 3
    assert locations["mysuru"]["applications"] == 1

    assert "chennai" not in locations


# =========================================================
# 8. MONTHLY TRENDS
# =========================================================

def test_application_trend_totals(analytics):

    total = sum(
        item["applications"]
        for item in analytics["application_trends"]
    )

    assert total == 4


def test_completed_work_trends(analytics):

    total = sum(
        item["completed_assignments"]
        for item in analytics[
            "completed_work_trends"
        ]
    )

    assert total == 1


# =========================================================
# 9. RATINGS
# =========================================================

def test_average_rating(analytics):

    assert (
        analytics["rating_kpis"]
        ["average_rating"] == 5
    )


def test_rating_count(analytics):

    assert (
        analytics["rating_kpis"]
        ["total_ratings"] == 1
    )


def test_five_star_ratings(analytics):

    assert (
        analytics["rating_kpis"]
        ["five_star_ratings"] == 1
    )


def test_rating_distribution(analytics):

    distribution = {
        item["rating"]: item["count"]
        for item in analytics[
            "rating_distribution"
        ]
    }

    assert distribution[5] == 1
    assert distribution[1] == 0

    assert sum(distribution.values()) == 1


# =========================================================
# 10. AVAILABILITY ANALYTICS
# =========================================================

def test_all_time_excludes_future_dates(analytics):

    availability = analytics["availability_kpis"]

    assert availability["recorded_days"] == 5

    assert availability["available_days"] == 3

    assert availability["unavailable_days"] == 2


def test_availability_rate(analytics):

    assert (
        analytics["availability_kpis"]
        ["availability_rate"] == 60
    )


def test_tomorrow_availability(analytics):

    assert (
        analytics["availability_kpis"]
        ["tomorrow_available"] is True
    )


def test_seven_day_availability_boundary(
    client, records
):

    response = client.get(
        ENDPOINT,
        query_string={"days": 7},
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    availability = response.get_json()[
        "availability_kpis"
    ]

    # Today, yesterday and six days ago.
    # Seven days ago must be excluded.

    assert availability["recorded_days"] == 3

    assert availability["available_days"] == 2

    assert availability["unavailable_days"] == 1

    assert availability["availability_rate"] == 66.67

    assert availability["tomorrow_available"] is True


def test_thirty_day_availability(
    client, records
):

    response = client.get(
        ENDPOINT,
        query_string={"days": 30},
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    availability = response.get_json()[
        "availability_kpis"
    ]

    assert availability["recorded_days"] == 4

    assert availability["available_days"] == 3

    assert availability["unavailable_days"] == 1

    assert availability["availability_rate"] == 75


def test_availability_distribution(analytics):

    distribution = {
        item["status"]: item["count"]
        for item in analytics[
            "availability_distribution"
        ]
    }

    assert distribution["AVAILABLE"] == 3

    assert distribution["UNAVAILABLE"] == 2


def test_availability_ignores_skill_location_filters(
    client, records, analytics
):

    response = client.get(
        ENDPOINT,
        query_string={
            "skill_id": records["mason"].id,
            "location": "Nonexistent Location",
        },
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    assert (
        response.get_json()["availability_kpis"]
        == analytics["availability_kpis"]
    )


# =========================================================
# 11. EMERGENCY REPLACEMENT
# =========================================================

def test_replacement_counts(analytics):

    replacement = analytics["replacement_kpis"]

    assert replacement["total_invitations"] == 2
    assert replacement["accepted_invitations"] == 1
    assert replacement["pending_invitations"] == 1
    assert replacement["rejected_invitations"] == 0
    assert replacement["expired_invitations"] == 0
    assert replacement["cancelled_invitations"] == 0


def test_replacement_acceptance_rate(analytics):

    assert (
        analytics["replacement_kpis"]
        ["acceptance_rate"] == 50
    )


def test_replacement_distribution(analytics):

    distribution = {
        item["status"]: item["count"]
        for item in analytics[
            "replacement_distribution"
        ]
    }

    assert distribution["ACCEPTED"] == 1

    assert distribution["PENDING"] == 1

    assert sum(distribution.values()) == 2


# =========================================================
# 12. DATE FILTERS
# =========================================================

@pytest.mark.parametrize(
    "days",
    [0, 7, 30, 90, 180, 365],
)
def test_valid_date_filters(
    client, records, days
):

    response = client.get(
        ENDPOINT,
        query_string={"days": days},
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    assert (
        response.get_json()["filters"]["days"]
        == days
    )


def test_recent_application_filter(
    client, records
):

    response = client.get(
        ENDPOINT,
        query_string={"days": 7},
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    data = response.get_json()

    assert (
        data["application_kpis"]
        ["total_applications"] == 3
    )


# =========================================================
# 13. SKILL AND LOCATION FILTERS
# =========================================================

def test_skill_filter(client, records):

    response = client.get(
        ENDPOINT,
        query_string={
            "skill_id": records["painter"].id
        },
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    data = response.get_json()

    assert (
        data["application_kpis"]
        ["total_applications"] == 3
    )


def test_location_filter(client, records):

    response = client.get(
        ENDPOINT,
        query_string={"location": "Mysuru"},
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    assert (
        response.get_json()["application_kpis"]
        ["total_applications"] == 1
    )


def test_location_case_insensitive(
    client, records
):

    response = client.get(
        ENDPOINT,
        query_string={
            "location": "  BENGALURU  "
        },
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    assert (
        response.get_json()["application_kpis"]
        ["total_applications"] == 3
    )


def test_combined_filters(client, records):

    response = client.get(
        ENDPOINT,
        query_string={
            "days": 7,
            "skill_id": records["painter"].id,
            "location": "Bengaluru",
        },
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    data = response.get_json()

    assert (
        data["application_kpis"]
        ["total_applications"] == 3
    )


def test_profile_independent_of_filters(
    client, records, analytics
):

    response = client.get(
        ENDPOINT,
        query_string={
            "days": 7,
            "location": "Nonexistent Location",
        },
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    assert (
        response.get_json()["profile_kpis"]
        == analytics["profile_kpis"]
    )


def test_filter_options_are_worker_scoped(
    analytics
):

    filters = analytics["filters"]

    skills = {
        item["name"]
        for item in filters["available_skills"]
    }

    assert skills == {"Painter", "Plumber"}

    assert set(
        filters["available_locations"]
    ) == {"bengaluru", "mysuru"}


# =========================================================
# 14. INVALID FILTER VALIDATION
# =========================================================

@pytest.mark.parametrize(
    "query",
    [
        {"days": "invalid"},
        {"days": -1},
        {"days": 15},
        {"days": 999},
        {"skill_id": "invalid"},
        {"skill_id": 0},
        {"skill_id": -5},
        {"location": "x" * 201},
    ],
)
def test_invalid_filters(
    client, records, query
):

    response = client.get(
        ENDPOINT,
        query_string=query,
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 400


# =========================================================
# 15. EMPTY RECORDS
# =========================================================

def test_empty_worker_analytics(
    client, records
):

    response = client.get(
        ENDPOINT,
        headers=auth_headers(
            records["empty_worker_user"]
        ),
    )

    assert response.status_code == 200

    data = response.get_json()

    applications = data["application_kpis"]
    wages = data["wage_kpis"]
    ratings = data["rating_kpis"]
    availability = data["availability_kpis"]
    replacement = data["replacement_kpis"]

    assert applications["total_applications"] == 0
    assert applications["selection_rate"] is None
    assert applications["completion_rate"] is None
    assert applications["average_match_score"] is None

    assert wages["average_offered_wage"] is None
    assert wages["estimated_completed_earnings"] == 0

    assert ratings["average_rating"] is None
    assert ratings["total_ratings"] == 0

    assert availability["recorded_days"] == 0
    assert availability["availability_rate"] is None
    assert availability["tomorrow_available"] is None

    assert replacement["total_invitations"] == 0
    assert replacement["acceptance_rate"] is None

    assert data["skill_analysis"] == []
    assert data["location_analysis"] == []
    assert data["application_trends"] == []
    assert data["completed_work_trends"] == []


def test_nonexistent_location(
    client, records
):

    response = client.get(
        ENDPOINT,
        query_string={
            "location": "Nonexistent Location"
        },
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    data = response.get_json()

    assert (
        data["application_kpis"]
        ["total_applications"] == 0
    )

    assert data["skill_analysis"] == []

    assert data["location_analysis"] == []


def test_nonexistent_skill(
    client, records
):

    response = client.get(
        ENDPOINT,
        query_string={"skill_id": 999999},
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    assert (
        response.get_json()["application_kpis"]
        ["total_applications"] == 0
    )


# =========================================================
# 16. READ-ONLY DATA INTEGRITY
# =========================================================

def test_analytics_does_not_modify_records(
    client, records
):

    models = [
        User,
        WorkerProfile,
        ContractorProfile,
        Skill,
        Job,
        JobApplication,
        Rating,
        Availability,
        ReplacementInvitation,
    ]

    def snapshot():

        return {
            model.__name__: [
                tuple(
                    getattr(record, column.key)
                    for column in model.__table__.columns
                )
                for record in model.query.order_by(
                    model.id
                ).all()
            ]
            for model in models
        }

    before = snapshot()

    response = client.get(
        ENDPOINT,
        headers=auth_headers(
            records["worker_user"]
        ),
    )

    assert response.status_code == 200

    db.session.expire_all()

    after = snapshot()

    assert before == after


def test_repeated_requests_consistent(
    client, records
):

    headers = auth_headers(
        records["worker_user"]
    )

    first = client.get(
        ENDPOINT,
        headers=headers,
    )

    second = client.get(
        ENDPOINT,
        headers=headers,
    )

    assert first.status_code == 200

    assert second.status_code == 200

    assert first.get_json() == second.get_json()