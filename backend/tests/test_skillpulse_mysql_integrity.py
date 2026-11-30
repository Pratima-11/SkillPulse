# pyright: reportCallIssue=false
"""
SkillPulse MySQL Database Integrity Validation.

Tests run exclusively against skillpulse_test.
The existing skillpulse database is never used.
"""

import os
from datetime import date, timedelta
from getpass import getpass

import pytest
from flask import Flask
from sqlalchemy import inspect, select, text, func
from sqlalchemy.engine import URL
from sqlalchemy.exc import IntegrityError, DBAPIError

from app.extensions import db

from models import (
    User,
    Skill,
    WorkerProfile,
    ContractorProfile,
    Job,
    JobApplication,
    Availability,
    Rating,
    Notification,
    WorkerPhoto,
    ReplacementInvitation,
    worker_skills,
)


pytestmark = pytest.mark.skipif(
    os.getenv("SKILLPULSE_MYSQL_TEST") != "1",
    reason="MySQL integration tests require explicit activation.",
)


EXPECTED_TABLES = {
    "users",
    "skills",
    "worker_profiles",
    "contractor_profiles",
    "worker_skills",
    "jobs",
    "job_applications",
    "availability",
    "ratings",
    "notifications",
    "worker_photos",
    "replacement_invitations",
}


# =========================================================
# SAFE MYSQL TEST DATABASE SETUP
# =========================================================

@pytest.fixture(scope="module")
def mysql_app():

    username = os.getenv("SKILLPULSE_MYSQL_USER", "root")
    password = getpass("Enter MySQL password: ")

    database_url = URL.create(
        drivername="mysql+pymysql",
        username=username,
        password=password,
        host="127.0.0.1",
        port=3306,
        database="skillpulse_test",
        query={"charset": "utf8mb4"},
    )

    app = Flask("skillpulse_mysql_integrity")

    app.config.update(
        TESTING=True,
        SQLALCHEMY_DATABASE_URI=database_url,
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
    )

    db.init_app(app)

    with app.app_context():

        # Safety checks before creating or deleting anything.
        assert db.engine.dialect.name == "mysql"
        assert db.engine.url.database == "skillpulse_test"

        with db.engine.connect() as conn:
            active_database = conn.execute(
                text("SELECT DATABASE()")
            ).scalar()

            assert active_database == "skillpulse_test"

        existing_tables = inspect(db.engine).get_table_names()

        if existing_tables:
            pytest.fail(
                "skillpulse_test is not empty. "
                "Stopping to protect existing records."
            )

        db.create_all()

        try:
            yield app

        finally:
            db.session.remove()

            assert db.engine.url.database == "skillpulse_test"

            db.drop_all()
            db.engine.dispose()


@pytest.fixture
def conn(mysql_app):

    connection = db.engine.connect()
    transaction = connection.begin()

    try:
        yield connection

    finally:
        if transaction.is_active:
            transaction.rollback()

        connection.close()


def insert_record(conn, model, **values):

    table = model.__table__

    result = conn.execute(
        table.insert().values(**values)
    )

    return result.inserted_primary_key[0]


def get_record(conn, model, record_id):

    table = model.__table__

    return conn.execute(
        select(table).where(table.c.id == record_id)
    ).mappings().one()


def expect_integrity_error(conn, statement, error_codes):

    with pytest.raises(IntegrityError) as error:
        conn.execute(statement)

    assert error.value.orig.args[0] in error_codes


# =========================================================
# SAMPLE TEST DATA
# =========================================================

@pytest.fixture
def records(conn):

    worker_user = insert_record(
        conn,
        User,
        email="mysql.worker@example.com",
        password_hash="test-only-placeholder",
        role="worker",
    )

    contractor_user = insert_record(
        conn,
        User,
        email="mysql.contractor@example.com",
        password_hash="test-only-placeholder",
        role="contractor",
    )

    worker_id = insert_record(
        conn,
        WorkerProfile,
        user_id=worker_user,
        full_name="Test Worker",
        phone="9999999999",
        expected_wage=800,
        experience_years=5,
        verification_status="verified",
        latitude=13.00,
        longitude=77.60,
        area_text="KR Puram",
    )

    contractor_id = insert_record(
        conn,
        ContractorProfile,
        user_id=contractor_user,
        company_name="Test Construction",
        contact_person="Test Contractor",
        phone="8888888888",
    )

    skill_id = insert_record(
        conn,
        Skill,
        name="Painter",
    )

    conn.execute(
        worker_skills.insert().values(
            worker_id=worker_id,
            skill_id=skill_id,
        )
    )

    job_date = date.today() + timedelta(days=1)

    job_id = insert_record(
        conn,
        Job,
        contractor_id=contractor_id,
        skill_id=skill_id,
        workers_required=2,
        job_date=job_date,
        latitude=13.00,
        longitude=77.60,
        area_text="KR Puram",
        wage=900,
        status="POSTED",
    )

    application_id = insert_record(
        conn,
        JobApplication,
        job_id=job_id,
        worker_id=worker_id,
        match_score=85,
        status="PENDING",
        score_breakdown={
            "location": 90,
            "experience": 80,
            "wage": 85,
            "reliability": 85,
        },
    )

    return {
        "worker_user": worker_user,
        "contractor_user": contractor_user,
        "worker_id": worker_id,
        "contractor_id": contractor_id,
        "skill_id": skill_id,
        "job_id": job_id,
        "application_id": application_id,
        "job_date": job_date,
    }


# =========================================================
# 1. DATABASE AND SCHEMA VALIDATION
# =========================================================

def test_mysql_connection(conn):

    assert conn.execute(
        text("SELECT 1")
    ).scalar() == 1


def test_isolated_database(conn):

    assert conn.execute(
        text("SELECT DATABASE()")
    ).scalar() == "skillpulse_test"


def test_mysql_version(conn):

    version = conn.execute(
        text("SELECT VERSION()")
    ).scalar()

    print("\nMySQL server version:", version)

    assert version


def test_all_required_tables(conn):

    tables = set(inspect(conn).get_table_names())

    assert tables == EXPECTED_TABLES


@pytest.mark.parametrize("table_name", sorted(EXPECTED_TABLES))
def test_primary_keys(conn, table_name):

    primary_key = inspect(conn).get_pk_constraint(
        table_name
    )

    assert primary_key["constrained_columns"]


def test_foreign_key_enforcement_enabled(conn):

    result = conn.execute(
        text("SELECT @@FOREIGN_KEY_CHECKS")
    ).scalar()

    assert result == 1


def test_transactional_storage_engine(conn):

    rows = conn.execute(text("""
        SELECT TABLE_NAME, ENGINE
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
    """)).all()

    assert len(rows) == 12

    for table_name, engine in rows:
        assert engine.upper() == "INNODB", table_name


# =========================================================
# 2. UNIQUE CONSTRAINTS
# =========================================================

def test_duplicate_user_email(conn, records):

    expect_integrity_error(
        conn,
        User.__table__.insert().values(
            email="mysql.worker@example.com",
            password_hash="test",
            role="worker",
        ),
        {1062},
    )


def test_duplicate_skill(conn, records):

    expect_integrity_error(
        conn,
        Skill.__table__.insert().values(name="Painter"),
        {1062},
    )


def test_duplicate_worker_profile(conn, records):

    expect_integrity_error(
        conn,
        WorkerProfile.__table__.insert().values(
            user_id=records["worker_user"],
            full_name="Duplicate Worker",
            phone="1234567890",
        ),
        {1062},
    )


def test_duplicate_contractor_profile(conn, records):

    expect_integrity_error(
        conn,
        ContractorProfile.__table__.insert().values(
            user_id=records["contractor_user"],
            company_name="Duplicate Company",
            contact_person="Duplicate Person",
            phone="1234567890",
        ),
        {1062},
    )


def test_duplicate_worker_skill(conn, records):

    expect_integrity_error(
        conn,
        worker_skills.insert().values(
            worker_id=records["worker_id"],
            skill_id=records["skill_id"],
        ),
        {1062},
    )


def test_duplicate_job_application(conn, records):

    expect_integrity_error(
        conn,
        JobApplication.__table__.insert().values(
            job_id=records["job_id"],
            worker_id=records["worker_id"],
        ),
        {1062},
    )


def test_duplicate_availability(conn, records):

    values = {
        "worker_id": records["worker_id"],
        "available_date": records["job_date"],
        "is_available": True,
    }

    insert_record(conn, Availability, **values)

    expect_integrity_error(
        conn,
        Availability.__table__.insert().values(**values),
        {1062},
    )


def test_duplicate_rating(conn, records):

    insert_record(
        conn,
        Rating,
        job_application_id=records["application_id"],
        rating_value=4,
    )

    expect_integrity_error(
        conn,
        Rating.__table__.insert().values(
            job_application_id=records["application_id"],
            rating_value=5,
        ),
        {1062},
    )


def test_duplicate_worker_photo(conn, records):

    insert_record(
        conn,
        WorkerPhoto,
        worker_id=records["worker_id"],
        file_name="test.png",
    )

    expect_integrity_error(
        conn,
        WorkerPhoto.__table__.insert().values(
            worker_id=records["worker_id"],
            file_name="duplicate.png",
        ),
        {1062},
    )


# =========================================================
# 3. FOREIGN KEY VALIDATION
# =========================================================

def test_invalid_worker_user(conn):

    expect_integrity_error(
        conn,
        WorkerProfile.__table__.insert().values(
            user_id=999999999,
            full_name="Invalid Worker",
            phone="1234567890",
        ),
        {1452},
    )


def test_invalid_contractor_user(conn):

    expect_integrity_error(
        conn,
        ContractorProfile.__table__.insert().values(
            user_id=999999999,
            company_name="Invalid Company",
            contact_person="Test",
            phone="1234567890",
        ),
        {1452},
    )


def test_invalid_job_skill(conn, records):

    expect_integrity_error(
        conn,
        Job.__table__.insert().values(
            contractor_id=records["contractor_id"],
            skill_id=999999999,
            job_date=records["job_date"],
            latitude=13.00,
            longitude=77.60,
            wage=900,
        ),
        {1452},
    )


def test_invalid_job_contractor(conn, records):

    expect_integrity_error(
        conn,
        Job.__table__.insert().values(
            contractor_id=999999999,
            skill_id=records["skill_id"],
            job_date=records["job_date"],
            latitude=13.00,
            longitude=77.60,
            wage=900,
        ),
        {1452},
    )


def test_invalid_application_job(conn, records):

    expect_integrity_error(
        conn,
        JobApplication.__table__.insert().values(
            job_id=999999999,
            worker_id=records["worker_id"],
        ),
        {1452},
    )


def test_invalid_application_worker(conn, records):

    expect_integrity_error(
        conn,
        JobApplication.__table__.insert().values(
            job_id=records["job_id"],
            worker_id=999999999,
        ),
        {1452},
    )


def test_invalid_availability_worker(conn):

    expect_integrity_error(
        conn,
        Availability.__table__.insert().values(
            worker_id=999999999,
            available_date=date.today(),
        ),
        {1452},
    )


def test_invalid_rating_application(conn):

    expect_integrity_error(
        conn,
        Rating.__table__.insert().values(
            job_application_id=999999999,
            rating_value=4,
        ),
        {1452},
    )


def test_invalid_notification_user(conn):

    expect_integrity_error(
        conn,
        Notification.__table__.insert().values(
            user_id=999999999,
            message="Invalid notification",
        ),
        {1452},
    )


def test_invalid_photo_worker(conn):

    expect_integrity_error(
        conn,
        WorkerPhoto.__table__.insert().values(
            worker_id=999999999,
            file_name="invalid.png",
        ),
        {1452},
    )


@pytest.mark.parametrize(
    "foreign_key",
    ["job_id", "worker_id", "contractor_id"],
)
def test_invalid_replacement_relationship(
    conn, records, foreign_key
):

    values = {
        "job_id": records["job_id"],
        "worker_id": records["worker_id"],
        "contractor_id": records["contractor_id"],
        "status": "PENDING",
    }

    values[foreign_key] = 999999999

    expect_integrity_error(
        conn,
        ReplacementInvitation.__table__.insert().values(
            **values
        ),
        {1452},
    )


# =========================================================
# 4. REQUIRED FIELDS AND CHECK CONSTRAINTS
# =========================================================

def test_null_user_email(conn):

    expect_integrity_error(
        conn,
        User.__table__.insert().values(
            email=None,
            password_hash="test",
            role="worker",
        ),
        {1048},
    )


def test_null_skill_name(conn):

    expect_integrity_error(
        conn,
        Skill.__table__.insert().values(name=None),
        {1048},
    )


def test_null_job_wage(conn, records):

    expect_integrity_error(
        conn,
        Job.__table__.insert().values(
            contractor_id=records["contractor_id"],
            skill_id=records["skill_id"],
            job_date=records["job_date"],
            latitude=13.00,
            longitude=77.60,
            wage=None,
        ),
        {1048},
    )


@pytest.mark.parametrize("invalid_rating", [0, 6, -1, 100])
def test_rating_range(conn, records, invalid_rating):

    with pytest.raises(DBAPIError) as error:

        insert_record(
            conn,
            Rating,
            job_application_id=records["application_id"],
            rating_value=invalid_rating,
        )

    # MySQL and MariaDB CHECK constraint error codes.
    assert error.value.orig.args[0] in {3819, 4025}


@pytest.mark.parametrize("valid_rating", [1, 2, 3, 4, 5])
def test_valid_rating(conn, records, valid_rating):

    rating_id = insert_record(
        conn,
        Rating,
        job_application_id=records["application_id"],
        rating_value=valid_rating,
    )

    rating = get_record(conn, Rating, rating_id)

    assert rating["rating_value"] == valid_rating


# =========================================================
# 5. DATA STORAGE AND PERSISTENCE
# =========================================================

def test_worker_data_storage(conn, records):

    worker = get_record(
        conn, WorkerProfile, records["worker_id"]
    )

    assert worker["full_name"] == "Test Worker"
    assert worker["expected_wage"] == 800
    assert worker["experience_years"] == 5
    assert worker["verification_status"] == "verified"


def test_worker_default_values(conn, records):

    worker = get_record(
        conn, WorkerProfile, records["worker_id"]
    )

    assert worker["jobs_completed"] == 0
    assert worker["jobs_accepted"] == 0
    assert worker["jobs_cancelled"] == 0
    assert worker["reliability_score"] == pytest.approx(0.5)


def test_job_data_storage(conn, records):

    job = get_record(conn, Job, records["job_id"])

    assert job["wage"] == 900
    assert job["workers_required"] == 2
    assert job["status"] == "POSTED"
    assert job["job_date"] == records["job_date"]


def test_application_json_storage(conn, records):

    application = get_record(
        conn,
        JobApplication,
        records["application_id"],
    )

    assert application["match_score"] == 85

    assert application["score_breakdown"] == {
        "location": 90,
        "experience": 80,
        "wage": 85,
        "reliability": 85,
    }


def test_availability_update(conn, records):

    availability_id = insert_record(
        conn,
        Availability,
        worker_id=records["worker_id"],
        available_date=records["job_date"],
        is_available=True,
    )

    table = Availability.__table__

    conn.execute(
        table.update()
        .where(table.c.id == availability_id)
        .values(is_available=False)
    )

    availability = get_record(
        conn, Availability, availability_id
    )

    assert not availability["is_available"]


def test_multiple_availability_dates(conn, records):

    for offset in range(3):

        insert_record(
            conn,
            Availability,
            worker_id=records["worker_id"],
            available_date=records["job_date"]
            + timedelta(days=offset),
        )

    table = Availability.__table__

    count = conn.execute(
        select(func.count())
        .select_from(table)
        .where(table.c.worker_id == records["worker_id"])
    ).scalar()

    assert count == 3


def test_notification_update(conn, records):

    notification_id = insert_record(
        conn,
        Notification,
        user_id=records["worker_user"],
        message="You have a new job match.",
    )

    notification = get_record(
        conn, Notification, notification_id
    )

    assert not notification["is_read"]

    table = Notification.__table__

    conn.execute(
        table.update()
        .where(table.c.id == notification_id)
        .values(is_read=True)
    )

    notification = get_record(
        conn, Notification, notification_id
    )

    assert notification["is_read"]


def test_replacement_invitation_storage(conn, records):

    invitation_id = insert_record(
        conn,
        ReplacementInvitation,
        job_id=records["job_id"],
        worker_id=records["worker_id"],
        contractor_id=records["contractor_id"],
        status="PENDING",
        match_score=85,
        score_breakdown={"location": 90},
    )

    invitation = get_record(
        conn, ReplacementInvitation, invitation_id
    )

    assert invitation["status"] == "PENDING"
    assert invitation["match_score"] == 85
    assert invitation["score_breakdown"]["location"] == 90


def test_replacement_invitation_update(conn, records):

    invitation_id = insert_record(
        conn,
        ReplacementInvitation,
        job_id=records["job_id"],
        worker_id=records["worker_id"],
        contractor_id=records["contractor_id"],
    )

    table = ReplacementInvitation.__table__

    conn.execute(
        table.update()
        .where(table.c.id == invitation_id)
        .values(status="ACCEPTED")
    )

    invitation = get_record(
        conn, ReplacementInvitation, invitation_id
    )

    assert invitation["status"] == "ACCEPTED"


# =========================================================
# 6. REFERENTIAL INTEGRITY
# =========================================================

def test_prevent_orphan_job_application(conn, records):

    table = Job.__table__

    expect_integrity_error(
        conn,
        table.delete().where(
            table.c.id == records["job_id"]
        ),
        {1451},
    )


def test_prevent_orphan_worker_profile(conn, records):

    table = User.__table__

    expect_integrity_error(
        conn,
        table.delete().where(
            table.c.id == records["worker_user"]
        ),
        {1451},
    )


def test_worker_photo_cascade_delete(conn):

    user_id = insert_record(
        conn,
        User,
        email="cascade@example.com",
        password_hash="test",
        role="worker",
    )

    worker_id = insert_record(
        conn,
        WorkerProfile,
        user_id=user_id,
        full_name="Cascade Worker",
        phone="1234567890",
    )

    photo_id = insert_record(
        conn,
        WorkerPhoto,
        worker_id=worker_id,
        file_name="cascade.png",
    )

    worker_table = WorkerProfile.__table__

    conn.execute(
        worker_table.delete().where(
            worker_table.c.id == worker_id
        )
    )

    photo_table = WorkerPhoto.__table__

    photo = conn.execute(
        select(photo_table).where(
            photo_table.c.id == photo_id
        )
    ).first()

    assert photo is None


# =========================================================
# 7. TRANSACTION VALIDATION
# =========================================================

def test_transaction_rollback(conn):

    savepoint = conn.begin_nested()

    skill_id = insert_record(
        conn,
        Skill,
        name="Rollback Test Skill",
    )

    assert get_record(conn, Skill, skill_id)

    savepoint.rollback()

    table = Skill.__table__

    result = conn.execute(
        select(table).where(table.c.id == skill_id)
    ).first()

    assert result is None


def test_transaction_commit(mysql_app):

    table = Skill.__table__

    with db.engine.begin() as connection:

        skill_id = insert_record(
            connection,
            Skill,
            name="Commit Test Skill",
        )

    # Read from a separate database connection.
    try:
        with db.engine.connect() as connection:

            result = connection.execute(
                select(table).where(
                    table.c.id == skill_id
                )
            ).mappings().one()

            assert result["name"] == "Commit Test Skill"

    finally:
        with db.engine.begin() as connection:

            connection.execute(
                table.delete().where(
                    table.c.id == skill_id
                )
            )


def test_atomic_transaction_rollback(conn):

    savepoint = conn.begin_nested()

    insert_record(
        conn,
        Skill,
        name="Atomic Test Skill",
    )

    expect_integrity_error(
        conn,
        Skill.__table__.insert().values(
            name="Atomic Test Skill"
        ),
        {1062},
    )

    savepoint.rollback()

    table = Skill.__table__

    result = conn.execute(
        select(table).where(
            table.c.name == "Atomic Test Skill"
        )
    ).first()

    assert result is None