"""Public Analytics tests using an isolated SQLite database."""

from datetime import date, datetime, timedelta, timezone

import pytest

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

ENDPOINT = "/api/public/analytics"

CHART_KEYS = (
    "skill_demand",
    "location_demand",
    "wage_analysis",
    "job_trends",
    "completed_work_trends",
)


class PublicAnalyticsTestConfig:
    TESTING = True
    SECRET_KEY = "isolated-public-analytics-secret"
    JWT_SECRET_KEY = "isolated-public-analytics-jwt-secret-32-bytes"
    SQLALCHEMY_DATABASE_URI = "sqlite://"
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {}


@pytest.fixture
def app():
    app = create_app(PublicAnalyticsTestConfig)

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


def create_user(name, role, active=True):
    user = User(
        email=f"{name}@public-analytics.example.test",
        role=role,
        password_hash="unused-test-hash",
        is_active=active,
    )

    db.session.add(user)
    db.session.flush()

    return user


@pytest.fixture
def records(app):
    contractors = []

    for index in range(3):
        user = create_user(
            f"contractor{index}",
            "contractor",
            active=index != 2,
        )

        contractor = ContractorProfile(
            user_id=user.id,
            company_name=f"Construction {index}",
            contact_person=f"Contractor {index}",
            phone=f"900000000{index}",
        )

        db.session.add(contractor)
        db.session.flush()

        contractors.append(contractor)

    for index, status in enumerate(
        ["verified", "verified", "pending"]
    ):
        user = create_user(f"worker{index}", "worker")

        worker = WorkerProfile(
            user_id=user.id,
            full_name=f"Worker {index}",
            phone=f"800000000{index}",
            verification_status=status,
            latitude=12.9716,
            longitude=77.5946,
            expected_wage=500,
            experience_years=2,
            area_text="Bengaluru",
        )

        db.session.add(worker)

    painter = Skill(name="Painter")
    plumber = Skill(name="Plumber")
    mason = Skill(name="Mason")
    carpenter = Skill(name="Carpenter")

    db.session.add_all([
        painter, plumber, mason, carpenter
    ])
    db.session.flush()

    now = datetime.now(timezone.utc).replace(tzinfo=None)

    def make_job(
        contractor,
        skill,
        wage,
        positions,
        area,
        status,
        age,
        work_offset=1,
    ):
        job = Job(
            contractor_id=contractor.id,
            skill_id=skill.id,
            job_date=date.today() + timedelta(days=work_offset),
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

    # Eligible cohort: 3 jobs, 2 contractors.

    make_job(
        contractors[0], painter,
        500, 2, "Bengaluru", "POSTED", 1
    )

    make_job(
        contractors[1], painter,
        700, 1, " bengaluru ", "COMPLETED", 2, -1
    )

    make_job(
        contractors[0], painter,
        900, 3, "BENGALURU", "MATCHING", 3
    )

    # Suppressed cohort: 2 jobs, 2 contractors.

    make_job(
        contractors[0], plumber,
        1000, 1, "Mysuru", "CANCELLED", 60
    )

    make_job(
        contractors[1], plumber,
        1200, 2, "Mysuru", "POSTED", 60, -1
    )

    # Suppressed cohort: 3 jobs, only 1 contractor.

    for wage in (600, 800, 1000):
        make_job(
            contractors[0], mason,
            wage, 1, "Chennai", "COMPLETED", 60, -60
        )

    db.session.commit()

    return {
        "painter": painter,
        "plumber": plumber,
        "mason": mason,
        "carpenter": carpenter,
    }


def get_analytics(client, params=None):
    response = client.get(
        ENDPOINT,
        query_string=params or {},
    )

    assert response.status_code == 200, response.get_json()

    return response.get_json()


def assert_suppressed(result):
    assert result["privacy"]["sufficient_data"] is False

    assert all(
        value is None
        for value in result["job_kpis"].values()
    )

    for key in CHART_KEYS:
        assert result[key] == []


# =========================================================
# 1. PUBLIC ACCESS AND RESPONSE STRUCTURE
# =========================================================

def test_public_access_without_login(client, records):
    assert client.get(ENDPOINT).status_code == 200


def test_cache_control(client, records):
    response = client.get(ENDPOINT)

    assert response.headers["Cache-Control"] == "no-store"


def test_response_structure(client, records):
    result = get_analytics(client)

    assert set(result) == {
        "platform_kpis",
        "job_kpis",
        "skill_demand",
        "location_demand",
        "wage_analysis",
        "job_trends",
        "completed_work_trends",
        "filters",
        "privacy",
    }


def test_privacy_threshold_metadata(client, records):
    privacy = get_analytics(client)["privacy"]

    assert privacy["minimum_job_records"] == 3
    assert privacy["minimum_distinct_contractors"] == 2
    assert privacy["sufficient_data"] is True


def test_post_not_allowed(client):
    assert client.post(ENDPOINT).status_code == 405


# =========================================================
# 2. PLATFORM KPI ACCURACY
# =========================================================

def test_verified_workers(client, records):
    result = get_analytics(client)

    assert result["platform_kpis"]["verified_workers"] == 2


def test_active_contractors(client, records):
    result = get_analytics(client)

    assert result["platform_kpis"]["active_contractors"] == 2


def test_platform_completed_jobs(client, records):
    result = get_analytics(client)

    assert result["platform_kpis"]["completed_jobs"] == 4


def test_platform_open_jobs(client, records):
    result = get_analytics(client)

    # Past-date POSTED jobs are not current open jobs.
    assert result["platform_kpis"]["open_jobs"] == 2


# =========================================================
# 3. JOB KPI ACCURACY
# =========================================================

def test_total_jobs(client, records):
    assert get_analytics(client)["job_kpis"]["total_jobs"] == 8


def test_total_positions(client, records):
    result = get_analytics(client)

    assert result["job_kpis"]["total_positions"] == 12


def test_completed_jobs(client, records):
    result = get_analytics(client)

    assert result["job_kpis"]["completed_jobs"] == 4


def test_open_jobs(client, records):
    result = get_analytics(client)

    assert result["job_kpis"]["open_jobs"] == 2


def test_completion_rate(client, records):
    result = get_analytics(client)

    assert result["job_kpis"]["completion_rate"] == 50


def test_average_offered_wage(client, records):
    result = get_analytics(client)

    assert result["job_kpis"]["average_offered_wage"] == 837.5


# =========================================================
# 4. FILTER VALIDATION
# =========================================================

@pytest.mark.parametrize(
    "days",
    [0, 7, 30, 90, 180, 365],
)
def test_valid_date_ranges(client, records, days):
    result = get_analytics(client, {"days": days})

    assert result["filters"]["days"] == days


@pytest.mark.parametrize(
    "params",
    [
        {"days": -1},
        {"days": 15},
        {"days": "invalid"},
        {"days": "1.5"},
        {"days": ""},
        {"skill_id": -1},
        {"skill_id": 0},
        {"skill_id": "invalid"},
        {"skill_id": "1.5"},
        {"skill_id": ""},
        {"location": "x" * 201},
    ],
)
def test_invalid_filters(client, records, params):
    response = client.get(
        ENDPOINT,
        query_string=params,
    )

    assert response.status_code == 400
    assert "error" in response.get_json()


# =========================================================
# 5. FILTER ACCURACY
# =========================================================

def test_skill_filter(client, records):
    result = get_analytics(
        client,
        {"skill_id": records["painter"].id},
    )

    assert result["job_kpis"]["total_jobs"] == 3
    assert result["job_kpis"]["total_positions"] == 6
    assert result["job_kpis"]["average_offered_wage"] == 700


def test_location_filter(client, records):
    result = get_analytics(
        client,
        {"location": "Bengaluru"},
    )

    assert result["job_kpis"]["total_jobs"] == 3


@pytest.mark.parametrize(
    "location",
    ["Bengaluru", "BENGALURU", "  bengaluru  "],
)
def test_location_normalisation(client, records, location):
    result = get_analytics(
        client,
        {"location": location},
    )

    assert result["filters"]["location"] == "bengaluru"
    assert result["job_kpis"]["total_jobs"] == 3


def test_date_filter(client, records):
    result = get_analytics(client, {"days": 7})

    assert result["job_kpis"]["total_jobs"] == 3
    assert result["job_kpis"]["total_positions"] == 6


def test_combined_filters(client, records):
    result = get_analytics(
        client,
        {
            "days": 30,
            "skill_id": records["painter"].id,
            "location": "Bengaluru",
        },
    )

    assert result["job_kpis"]["total_jobs"] == 3
    assert result["privacy"]["sufficient_data"] is True


def test_global_kpis_unaffected_by_filters(client, records):
    original = get_analytics(client)

    filtered = get_analytics(
        client,
        {"location": "Unknown Location"},
    )

    assert original["platform_kpis"] == filtered["platform_kpis"]


def test_filter_options_remain_stable(client, records):
    original = get_analytics(client)

    filtered = get_analytics(
        client,
        {"location": "Unknown Location"},
    )

    for key in ("available_skills", "available_locations"):
        assert original["filters"][key] == filtered["filters"][key]


# =========================================================
# 6. SMALL-GROUP SUPPRESSION
# =========================================================

def test_minimum_job_threshold(client, records):
    result = get_analytics(
        client,
        {"skill_id": records["plumber"].id},
    )

    assert_suppressed(result)


def test_minimum_contractor_threshold(client, records):
    result = get_analytics(
        client,
        {"skill_id": records["mason"].id},
    )

    assert_suppressed(result)


def test_exact_threshold_is_eligible(client, records):
    result = get_analytics(
        client,
        {"skill_id": records["painter"].id},
    )

    assert result["privacy"]["sufficient_data"] is True
    assert result["job_kpis"]["total_jobs"] == 3


@pytest.mark.parametrize(
    "location",
    ["Mysuru", "Chennai", "Unknown Location"],
)
def test_location_suppression(client, records, location):
    result = get_analytics(
        client,
        {"location": location},
    )

    assert_suppressed(result)


def test_empty_skill_suppression(client, records):
    result = get_analytics(
        client,
        {"skill_id": records["carpenter"].id},
    )

    assert_suppressed(result)


def test_nonexistent_skill_suppression(client, records):
    result = get_analytics(
        client,
        {"skill_id": 999999},
    )

    assert_suppressed(result)


def test_empty_database(client):
    result = get_analytics(client)

    assert_suppressed(result)

    assert result["platform_kpis"] == {
        "verified_workers": 0,
        "active_contractors": 0,
        "completed_jobs": 0,
        "open_jobs": 0,
    }


# =========================================================
# 7. FILTER OPTION SUPPRESSION
# =========================================================

def test_eligible_skill_options(client, records):
    result = get_analytics(client)

    assert result["filters"]["available_skills"] == [
        {
            "id": records["painter"].id,
            "name": "Painter",
        }
    ]


def test_eligible_location_options(client, records):
    result = get_analytics(client)

    assert result["filters"]["available_locations"] == [
        "bengaluru"
    ]


# =========================================================
# 8. CHART ACCURACY AND GROUP SUPPRESSION
# =========================================================

def test_skill_demand(client, records):
    result = get_analytics(client)

    assert result["skill_demand"] == [
        {
            "skill": "Painter",
            "jobs": 3,
            "workers_required": 6,
        }
    ]


def test_location_demand(client, records):
    result = get_analytics(client)

    assert result["location_demand"] == [
        {
            "location": "bengaluru",
            "jobs": 3,
            "workers_required": 6,
        }
    ]


def test_wage_analysis(client, records):
    result = get_analytics(client)

    assert result["wage_analysis"] == [
        {
            "skill": "Painter",
            "average_wage": 700,
            "sample_size": 3,
        }
    ]


def test_monthly_posting_thresholds(client, records):
    result = get_analytics(client)

    now = datetime.now(timezone.utc).replace(tzinfo=None)

    groups = {}

    for job in Job.query.all():
        month = job.created_at.strftime("%Y-%m")

        group = groups.setdefault(
            month,
            {"count": 0, "contractors": set()},
        )

        group["count"] += 1
        group["contractors"].add(job.contractor_id)

    expected = [
        {
            "month": month,
            "jobs_posted": group["count"],
        }
        for month, group in sorted(groups.items())
        if group["count"] >= 3
        and len(group["contractors"]) >= 2
    ]

    assert result["job_trends"] == expected


def test_completed_work_thresholds(client, records):
    result = get_analytics(client)

    # Three completed Mason jobs belong to one contractor.
    # The other completed job is in a separate month.

    assert result["completed_work_trends"] == []


def test_eligible_completed_work_trend(client, records):
    jobs = Job.query.filter_by(
        skill_id=records["painter"].id
    ).all()

    work_date = date.today() - timedelta(days=1)

    for job in jobs:
        job.status = "COMPLETED"
        job.job_date = work_date

    db.session.commit()

    result = get_analytics(client)

    assert result["completed_work_trends"] == [
        {
            "month": work_date.strftime("%Y-%m"),
            "completed_jobs": 3,
        }
    ]


# =========================================================
# 9. PUBLIC RESPONSE DATA EXPOSURE
# =========================================================

def test_no_private_record_fields(client, records):
    forbidden_keys = {
        "email",
        "phone",
        "password_hash",
        "full_name",
        "contact_person",
        "company_name",
        "user_id",
        "worker_id",
        "contractor_id",
        "job_id",
        "latitude",
        "longitude",
        "match_score",
        "score_breakdown",
        "reliability_score",
    }

    def inspect(value):
        if isinstance(value, dict):
            assert not forbidden_keys.intersection(value)

            for child in value.values():
                inspect(child)

        elif isinstance(value, list):
            for child in value:
                inspect(child)

    inspect(get_analytics(client))


def test_no_individual_wage_extremes(client, records):
    result = get_analytics(client)

    for row in result["wage_analysis"]:
        assert "minimum_wage" not in row
        assert "maximum_wage" not in row
        assert row["sample_size"] >= 3


# =========================================================
# 10. EXISTING API REGRESSION
# =========================================================

def test_existing_public_stats(client, records):
    response = client.get("/api/public/stats")

    assert response.status_code == 200

    result = response.get_json()

    assert result["verified_workers"] == 2
    assert result["contractors"] == 3
    assert result["jobs_completed"] == 4
    assert result["open_jobs"] == 2
    assert result["average_rating"] is None


def test_existing_stats_unchanged(client, records):
    before = client.get("/api/public/stats").get_json()

    get_analytics(client)
    get_analytics(client, {"days": 7})

    after = client.get("/api/public/stats").get_json()

    assert before == after


# =========================================================
# 11. READ-ONLY BEHAVIOUR
# =========================================================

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

    get_analytics(client)
    get_analytics(client, {"days": 30})
    get_analytics(client, {"location": "Bengaluru"})
    get_analytics(client, {"location": "Unknown Location"})

    db.session.expire_all()

    assert snapshot() == before