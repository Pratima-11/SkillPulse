# pyright: reportCallIssue=false
"""
SkillPulse MySQL concurrency and double-booking tests.

Uses only the isolated skillpulse_test database.
Never connects to the original skillpulse database.
"""

import os
from datetime import date, timedelta
from getpass import getpass
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor

import pytest

from flask import Flask
from flask_jwt_extended import create_access_token
from sqlalchemy import inspect, text
from sqlalchemy.engine import URL

from app.extensions import db, jwt

from models import (
    User,
    WorkerProfile,
    ContractorProfile,
    Skill,
    Job,
    JobApplication,
    Availability,
    ReplacementInvitation,
    Rating,
    Notification,
)

from routes.contractor_routes import contractor_bp
from routes.worker_routes import worker_bp
from routes.job_routes import job_bp


pytestmark = pytest.mark.skipif(
    os.getenv("SKILLPULSE_MYSQL_TEST") != "1",
    reason="MySQL concurrency testing requires activation.",
)


# =========================================================
# ISOLATED DATABASE
# =========================================================

@pytest.fixture(scope="module")
def mysql_app():

    url = URL.create(
        drivername="mysql+pymysql",
        username=os.getenv("SKILLPULSE_MYSQL_USER", "root"),
        password=getpass("Enter MySQL password: "),
        host="127.0.0.1",
        port=3306,
        database="skillpulse_test",
        query={"charset": "utf8mb4"},
    )

    app = Flask("skillpulse_concurrency_tests")

    app.config.update(
        TESTING=True,
        PROPAGATE_EXCEPTIONS=False,
        JWT_SECRET_KEY=os.urandom(32).hex(),
        SQLALCHEMY_DATABASE_URI=url,
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
    )

    db.init_app(app)
    jwt.init_app(app)

    app.register_blueprint(contractor_bp)
    app.register_blueprint(worker_bp)
    app.register_blueprint(job_bp)

    with app.app_context():

        assert db.engine.dialect.name == "mysql"
        assert db.engine.url.database == "skillpulse_test"

        with db.engine.connect() as connection:

            assert connection.execute(
                text("SELECT DATABASE()")
            ).scalar() == "skillpulse_test"

        if inspect(db.engine).get_table_names():
            pytest.fail(
                "Test database is not empty. "
                "Stopping to protect existing records."
            )

        db.create_all()

    try:
        yield app

    finally:
        with app.app_context():

            db.session.remove()

            assert db.engine.url.database == "skillpulse_test"

            db.drop_all()
            db.engine.dispose()


@pytest.fixture
def app(mysql_app):

    with mysql_app.app_context():

        assert db.engine.url.database == "skillpulse_test"

        for table in reversed(db.metadata.sorted_tables):
            db.session.execute(table.delete())

        db.session.commit()

    yield mysql_app


# =========================================================
# TEST DATA HELPERS
# =========================================================

def create_worker(number, skill, job_date):

    user = User(
        email=f"worker{number}@test.example",
        password_hash="test-only-placeholder",
        role="worker",
    )

    db.session.add(user)
    db.session.flush()

    worker = WorkerProfile(
        user_id=user.id,
        full_name=f"Test Worker {number}",
        phone="9999999999",
        expected_wage=800,
        experience_years=5,
        latitude=13.00,
        longitude=77.60,
        verification_status="verified",
    )

    worker.skills.append(skill)

    db.session.add(worker)
    db.session.flush()

    db.session.add(
        Availability(
            worker_id=worker.id,
            available_date=job_date,
            is_available=True,
        )
    )

    return worker


def create_contractor(number):

    user = User(
        email=f"contractor{number}@test.example",
        password_hash="test-only-placeholder",
        role="contractor",
    )

    db.session.add(user)
    db.session.flush()

    contractor = ContractorProfile(
        user_id=user.id,
        company_name=f"Test Company {number}",
        contact_person="Test Contractor",
        phone="8888888888",
    )

    db.session.add(contractor)
    db.session.flush()

    return contractor


def create_job(contractor, skill, job_date, capacity=1):

    job = Job(
        contractor_id=contractor.id,
        skill_id=skill.id,
        job_date=job_date,
        workers_required=capacity,
        latitude=13.00,
        longitude=77.60,
        wage=900,
        status="APPLICANTS",
    )

    db.session.add(job)
    db.session.flush()

    return job


def create_application(job, worker, status="PENDING"):

    application = JobApplication(
        job_id=job.id,
        worker_id=worker.id,
        match_score=85,
        status=status,
    )

    db.session.add(application)
    db.session.flush()

    return application


def create_invitation(job, worker):

    invitation = ReplacementInvitation(
        job_id=job.id,
        worker_id=worker.id,
        contractor_id=job.contractor_id,
        status="PENDING",
        match_score=85,
    )

    db.session.add(invitation)
    db.session.flush()

    return invitation


def auth_headers(user_id, role):

    token = create_access_token(
        identity=str(user_id),
        additional_claims={"role": role},
    )

    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def data(app):

    with app.app_context():

        job_date = date.today() + timedelta(days=1)

        skill = Skill(name="Painter")

        db.session.add(skill)
        db.session.flush()

        worker1 = create_worker(1, skill, job_date)
        worker2 = create_worker(2, skill, job_date)

        contractor1 = create_contractor(1)
        contractor2 = create_contractor(2)

        job1 = create_job(
            contractor1, skill, job_date
        )

        job2 = create_job(
            contractor2, skill, job_date
        )

        result = {
            "worker1": worker1.id,
            "worker2": worker2.id,
            "contractor1": contractor1.id,
            "contractor2": contractor2.id,
            "job1": job1.id,
            "job2": job2.id,
            "date": job_date.isoformat(),

            "worker1_headers": auth_headers(
                worker1.user_id, "worker"
            ),

            "worker2_headers": auth_headers(
                worker2.user_id, "worker"
            ),

            "contractor1_headers": auth_headers(
                contractor1.user_id, "contractor"
            ),

            "contractor2_headers": auth_headers(
                contractor2.user_id, "contractor"
            ),
        }

        db.session.commit()

        return result


def add_application(app, job_id, worker_id, status="PENDING"):

    with app.app_context():

        job = db.session.get(Job, job_id)
        worker = db.session.get(WorkerProfile, worker_id)

        application = create_application(
            job, worker, status
        )

        application_id = application.id

        db.session.commit()

        return application_id


def add_invitation(app, job_id, worker_id):

    with app.app_context():

        job = db.session.get(Job, job_id)
        worker = db.session.get(WorkerProfile, worker_id)

        invitation = create_invitation(job, worker)

        invitation_id = invitation.id

        db.session.commit()

        return invitation_id


# =========================================================
# PARALLEL REQUEST EXECUTION
# =========================================================

def parallel_requests(app, requests):

    barrier = Barrier(len(requests))

    def execute_request(request_data):

        with app.test_client() as client:

            barrier.wait(timeout=15)

            response = client.post(
                request_data["url"],
                headers=request_data["headers"],
                json=request_data.get("json", {}),
            )

            return {
                "status": response.status_code,
                "body": response.get_json(silent=True),
            }

    with ThreadPoolExecutor(
        max_workers=len(requests)
    ) as executor:

        futures = [
            executor.submit(execute_request, item)
            for item in requests
        ]

        results = [
            future.result(timeout=60)
            for future in futures
        ]

    print("\nConcurrent responses:", results)

    return results


def assert_one_success(results, success_codes):

    statuses = [item["status"] for item in results]

    assert all(
        status in {200, 201, 400, 404, 409}
        for status in statuses
    ), results

    assert sum(
        status in success_codes
        for status in statuses
    ) == 1, results


# =========================================================
# TEST 1: SIMULTANEOUS DUPLICATE APPLICATIONS
# =========================================================

def test_concurrent_duplicate_application(app, data):

    request_data = {
        "url": f"/api/jobs/{data['job1']}/apply",
        "headers": data["worker1_headers"],
    }

    results = parallel_requests(
        app, [request_data, request_data]
    )

    with app.app_context():

        count = JobApplication.query.filter_by(
            job_id=data["job1"],
            worker_id=data["worker1"],
        ).count()

        assert count == 1

    assert_one_success(results, {201})


# =========================================================
# TEST 2: TWO CONTRACTORS SELECTING THE SAME WORKER
# =========================================================

def test_concurrent_same_day_double_booking(app, data):

    application1 = add_application(
        app, data["job1"], data["worker1"]
    )

    application2 = add_application(
        app, data["job2"], data["worker1"]
    )

    results = parallel_requests(
        app,
        [
            {
                "url": (
                    f"/api/contractor/applications/"
                    f"{application1}/select"
                ),
                "headers": data["contractor1_headers"],
            },
            {
                "url": (
                    f"/api/contractor/applications/"
                    f"{application2}/select"
                ),
                "headers": data["contractor2_headers"],
            },
        ],
    )

    with app.app_context():

        selected_count = JobApplication.query.filter_by(
            worker_id=data["worker1"],
            status="SELECTED",
        ).count()

        assert selected_count == 1, (
            "Worker was double-booked for the same date."
        )

    assert_one_success(results, {200})


# =========================================================
# TEST 3: COMPETITION FOR THE LAST VACANCY
# =========================================================

def test_concurrent_job_capacity(app, data):

    application1 = add_application(
        app, data["job1"], data["worker1"]
    )

    application2 = add_application(
        app, data["job1"], data["worker2"]
    )

    results = parallel_requests(
        app,
        [
            {
                "url": (
                    f"/api/contractor/applications/"
                    f"{application1}/select"
                ),
                "headers": data["contractor1_headers"],
            },
            {
                "url": (
                    f"/api/contractor/applications/"
                    f"{application2}/select"
                ),
                "headers": data["contractor1_headers"],
            },
        ],
    )

    with app.app_context():

        selected_count = JobApplication.query.filter_by(
            job_id=data["job1"],
            status="SELECTED",
        ).count()

        assert selected_count == 1, (
            "Job capacity exceeded."
        )

    assert_one_success(results, {200})


# =========================================================
# TEST 4: REPEATED SELECTION OF SAME APPLICATION
# =========================================================

def test_concurrent_repeated_selection(app, data):

    application_id = add_application(
        app, data["job1"], data["worker1"]
    )

    request_data = {
        "url": (
            f"/api/contractor/applications/"
            f"{application_id}/select"
        ),
        "headers": data["contractor1_headers"],
    }

    results = parallel_requests(
        app, [request_data, request_data]
    )

    with app.app_context():

        worker = db.session.get(
            WorkerProfile, data["worker1"]
        )

        assert worker.jobs_accepted == 1

        application = db.session.get(
            JobApplication, application_id
        )

        assert application.status == "SELECTED"

        notifications = Notification.query.filter_by(
            user_id=worker.user_id,
            notif_type="SELECTED",
        ).count()

        assert notifications == 1

    assert_one_success(results, {200})


# =========================================================
# TEST 5: COMPETING REPLACEMENT ACCEPTANCES
# =========================================================

def test_concurrent_replacement_capacity(app, data):

    invitation1 = add_invitation(
        app, data["job1"], data["worker1"]
    )

    invitation2 = add_invitation(
        app, data["job1"], data["worker2"]
    )

    results = parallel_requests(
        app,
        [
            {
                "url": (
                    f"/api/worker/replacement-invitations/"
                    f"{invitation1}/accept"
                ),
                "headers": data["worker1_headers"],
            },
            {
                "url": (
                    f"/api/worker/replacement-invitations/"
                    f"{invitation2}/accept"
                ),
                "headers": data["worker2_headers"],
            },
        ],
    )

    with app.app_context():

        selected_count = JobApplication.query.filter_by(
            job_id=data["job1"],
            status="SELECTED",
        ).count()

        accepted_count = ReplacementInvitation.query.filter_by(
            job_id=data["job1"],
            status="ACCEPTED",
        ).count()

        assert selected_count == 1
        assert accepted_count == 1

    assert_one_success(results, {200})


# =========================================================
# TEST 6: REPEATED REPLACEMENT ACCEPTANCE
# =========================================================

def test_concurrent_same_invitation(app, data):

    invitation_id = add_invitation(
        app, data["job1"], data["worker1"]
    )

    request_data = {
        "url": (
            f"/api/worker/replacement-invitations/"
            f"{invitation_id}/accept"
        ),
        "headers": data["worker1_headers"],
    }

    results = parallel_requests(
        app, [request_data, request_data]
    )

    with app.app_context():

        count = JobApplication.query.filter_by(
            job_id=data["job1"],
            worker_id=data["worker1"],
            status="SELECTED",
        ).count()

        worker = db.session.get(
            WorkerProfile, data["worker1"]
        )

        assert count == 1
        assert worker.jobs_accepted == 1

    assert_one_success(results, {200})


# =========================================================
# TEST 7: SAME WORKER ACCEPTING TWO REPLACEMENTS
# =========================================================

def test_concurrent_replacement_double_booking(app, data):

    invitation1 = add_invitation(
        app, data["job1"], data["worker1"]
    )

    invitation2 = add_invitation(
        app, data["job2"], data["worker1"]
    )

    results = parallel_requests(
        app,
        [
            {
                "url": (
                    f"/api/worker/replacement-invitations/"
                    f"{invitation1}/accept"
                ),
                "headers": data["worker1_headers"],
            },
            {
                "url": (
                    f"/api/worker/replacement-invitations/"
                    f"{invitation2}/accept"
                ),
                "headers": data["worker1_headers"],
            },
        ],
    )

    with app.app_context():

        selected_count = JobApplication.query.filter_by(
            worker_id=data["worker1"],
            status="SELECTED",
        ).count()

        assert selected_count == 1, (
            "Worker accepted conflicting replacement jobs."
        )

    assert_one_success(results, {200})


# =========================================================
# TEST 8: CONCURRENT AVAILABILITY INSERTS
# =========================================================

def test_concurrent_availability(app, data):

    new_date = (
        date.today() + timedelta(days=3)
    ).isoformat()

    request_data = {
        "url": "/api/worker/availability",
        "headers": data["worker1_headers"],
        "json": {
            "available_date": new_date,
            "is_available": True,
        },
    }

    results = parallel_requests(
        app, [request_data, request_data]
    )

    with app.app_context():

        count = Availability.query.filter_by(
            worker_id=data["worker1"],
            available_date=date.fromisoformat(new_date),
        ).count()

        assert count == 1

    assert all(
        item["status"] == 200
        for item in results
    ), results


# =========================================================
# TEST 9: CONCURRENT DUPLICATE RATINGS
# =========================================================

def test_concurrent_duplicate_rating(app, data):

    application_id = add_application(
        app,
        data["job1"],
        data["worker1"],
        status="COMPLETED",
    )

    request_data = {
        "url": (
            f"/api/contractor/applications/"
            f"{application_id}/rate"
        ),
        "headers": data["contractor1_headers"],
        "json": {
            "rating_value": 5,
            "comment": "Excellent work",
        },
    }

    results = parallel_requests(
        app, [request_data, request_data]
    )

    with app.app_context():

        count = Rating.query.filter_by(
            job_application_id=application_id
        ).count()

        assert count == 1

        worker = db.session.get(
            WorkerProfile, data["worker1"]
        )

        assert worker.average_rating == pytest.approx(5)

    assert_one_success(results, {201})


# =========================================================
# TEST 10: SEQUENTIAL SAME-DAY BOOKING PREVENTION
# =========================================================

def test_sequential_double_booking(app, data):

    application1 = add_application(
        app, data["job1"], data["worker1"]
    )

    application2 = add_application(
        app, data["job2"], data["worker1"]
    )

    with app.test_client() as client:

        first = client.post(
            f"/api/contractor/applications/{application1}/select",
            headers=data["contractor1_headers"],
            json={},
        )

        second = client.post(
            f"/api/contractor/applications/{application2}/select",
            headers=data["contractor2_headers"],
            json={},
        )

    assert first.status_code == 200

    with app.app_context():

        selected_count = JobApplication.query.filter_by(
            worker_id=data["worker1"],
            status="SELECTED",
        ).count()

        assert selected_count == 1, (
            "Sequential double booking was not prevented."
        )

    assert second.status_code in {400, 409}