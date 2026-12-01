"""
SkillPulse Public Analytics.

Read-only, aggregated labour market insights.
No authentication or database schema changes required.

Offered wages are not verified payments.
Historical workforce demand is not live vacancy availability.
"""

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func

from models.job import Job
from models.skill import Skill
from models.user import User
from models.worker_profile import WorkerProfile
from models.contractor_profile import ContractorProfile


# =========================================================
# PUBLIC DATA PRIVACY THRESHOLDS
# =========================================================

MIN_PUBLIC_JOBS = 3
MIN_PUBLIC_CONTRACTORS = 2

OPEN_JOB_STATUSES = (
    "POSTED",
    "MATCHING",
    "APPLICANTS",
)


# =========================================================
# HELPER FUNCTIONS
# =========================================================

def rounded(value):
    if value is None:
        return None

    return round(float(value), 2)


def percentage(numerator, denominator):
    if not denominator:
        return None

    return rounded(numerator * 100 / denominator)


def eligible_group(job_count, contractor_count):
    return (
        job_count >= MIN_PUBLIC_JOBS
        and contractor_count >= MIN_PUBLIC_CONTRACTORS
    )


# =========================================================
# PUBLIC ANALYTICS SERVICE
# =========================================================

def get_public_analytics(
    days=0,
    skill_id=None,
    location=None,
):
    """
    Return aggregated public workforce analytics.

    Date filters refer to job posting dates.

    Platform-wide statistics are independent of job filters.
    """

    today = date.today()

    area = func.lower(func.trim(Job.area_text))

    location = (
        location.strip().lower()
        if location
        else None
    )

    # =====================================================
    # 1. PLATFORM-WIDE PUBLIC STATISTICS
    # =====================================================

    verified_workers = (
        WorkerProfile.query
        .filter_by(verification_status="verified")
        .count()
    )

    active_contractors = (
        ContractorProfile.query
        .join(
            User,
            ContractorProfile.user_id == User.id
        )
        .filter(User.is_active.is_(True))
        .count()
    )

    platform_completed_jobs = (
        Job.query
        .filter(Job.status == "COMPLETED")
        .count()
    )

    platform_open_jobs = (
        Job.query
        .filter(
            Job.status.in_(OPEN_JOB_STATUSES),
            Job.job_date >= today,
        )
        .count()
    )

    platform_kpis = {
        "verified_workers": verified_workers,
        "active_contractors": active_contractors,
        "completed_jobs": platform_completed_jobs,
        "open_jobs": platform_open_jobs,
    }

    # =====================================================
    # 2. FILTER OPTIONS
    # =====================================================

    # Only expose locations and skills with sufficient
    # historical job records from multiple contractors.

    eligible_skills = (
        Job.query
        .join(Skill, Job.skill_id == Skill.id)
        .with_entities(
            Skill.id,
            Skill.name,
        )
        .group_by(Skill.id, Skill.name)
        .having(
            func.count(Job.id) >= MIN_PUBLIC_JOBS
        )
        .having(
            func.count(
                func.distinct(Job.contractor_id)
            ) >= MIN_PUBLIC_CONTRACTORS
        )
        .order_by(Skill.name)
        .all()
    )

    eligible_locations = (
        Job.query
        .filter(
            Job.area_text.isnot(None),
            func.trim(Job.area_text) != "",
        )
        .with_entities(area)
        .group_by(area)
        .having(
            func.count(Job.id) >= MIN_PUBLIC_JOBS
        )
        .having(
            func.count(
                func.distinct(Job.contractor_id)
            ) >= MIN_PUBLIC_CONTRACTORS
        )
        .order_by(area)
        .all()
    )

    available_skills = [
        {
            "id": int(skill_id_value),
            "name": skill_name,
        }
        for skill_id_value, skill_name
        in eligible_skills
    ]

    available_locations = [
        row[0]
        for row in eligible_locations
    ]

    # =====================================================
    # 3. FILTERED JOB QUERY
    # =====================================================

    jobs = Job.query

    if days > 0:
        cutoff = (
            datetime.now(timezone.utc)
            .replace(tzinfo=None)
            - timedelta(days=days)
        )

        jobs = jobs.filter(
            Job.created_at >= cutoff
        )

    if skill_id is not None:
        jobs = jobs.filter(
            Job.skill_id == skill_id
        )

    if location:
        jobs = jobs.filter(
            area == location
        )

    total_jobs, contractor_count = (
        jobs.with_entities(
            func.count(Job.id),
            func.count(
                func.distinct(Job.contractor_id)
            ),
        )
        .one()
    )

    total_jobs = int(total_jobs or 0)
    contractor_count = int(contractor_count or 0)

    sufficient_data = eligible_group(
        total_jobs,
        contractor_count,
    )

    # =====================================================
    # 4. DEFAULT RESPONSE
    # =====================================================

    result = {
        "platform_kpis": platform_kpis,

        "job_kpis": {
            "total_jobs": None,
            "open_jobs": None,
            "completed_jobs": None,
            "total_positions": None,
            "completion_rate": None,
            "average_offered_wage": None,
        },

        "skill_demand": [],
        "location_demand": [],
        "wage_analysis": [],
        "job_trends": [],
        "completed_work_trends": [],

        "filters": {
            "days": days,
            "skill_id": skill_id,
            "location": location,
            "available_skills": available_skills,
            "available_locations": available_locations,
        },

        "privacy": {
            "minimum_job_records": MIN_PUBLIC_JOBS,
            "minimum_distinct_contractors":
                MIN_PUBLIC_CONTRACTORS,
            "sufficient_data": sufficient_data,
        },
    }

    # Do not expose exact statistics for small cohorts.

    if not sufficient_data:
        return result

    # =====================================================
    # 5. FILTERED JOB PERFORMANCE
    # =====================================================

    completed_jobs = (
        jobs.filter(
            Job.status == "COMPLETED"
        )
        .count()
    )

    open_jobs = (
        jobs.filter(
            Job.status.in_(OPEN_JOB_STATUSES),
            Job.job_date >= today,
        )
        .count()
    )

    total_positions = (
        jobs.with_entities(
            func.sum(Job.workers_required)
        )
        .scalar()
        or 0
    )

    average_offered_wage = (
        jobs.with_entities(
            func.avg(Job.wage)
        )
        .scalar()
    )

    result["job_kpis"] = {
        "total_jobs": total_jobs,
        "open_jobs": open_jobs,
        "completed_jobs": completed_jobs,
        "total_positions": int(total_positions),
        "completion_rate": percentage(
            completed_jobs,
            total_jobs,
        ),
        "average_offered_wage": rounded(
            average_offered_wage
        ),
    }

    # =====================================================
    # 6. SKILL-WISE WORKFORCE DEMAND
    # =====================================================

    skill_rows = (
        jobs.join(
            Skill,
            Job.skill_id == Skill.id,
        )
        .with_entities(
            Skill.name,
            func.count(Job.id),
            func.sum(Job.workers_required),
            func.avg(Job.wage),
            func.count(
                func.distinct(Job.contractor_id)
            ),
        )
        .group_by(Skill.id, Skill.name)
        .having(
            func.count(Job.id) >= MIN_PUBLIC_JOBS
        )
        .having(
            func.count(
                func.distinct(Job.contractor_id)
            ) >= MIN_PUBLIC_CONTRACTORS
        )
        .order_by(
            func.sum(Job.workers_required).desc(),
            Skill.name,
        )
        .all()
    )

    for (
        skill_name,
        job_count,
        positions,
        average_wage,
        distinct_contractors,
    ) in skill_rows:

        result["skill_demand"].append({
            "skill": skill_name,
            "jobs": int(job_count),
            "workers_required": int(positions or 0),
        })

        result["wage_analysis"].append({
            "skill": skill_name,
            "average_wage": rounded(average_wage),
            "sample_size": int(job_count),
        })

    # =====================================================
    # 7. LOCATION-WISE WORKFORCE DEMAND
    # =====================================================

    location_rows = (
        jobs.filter(
            Job.area_text.isnot(None),
            func.trim(Job.area_text) != "",
        )
        .with_entities(
            area,
            func.count(Job.id),
            func.sum(Job.workers_required),
        )
        .group_by(area)
        .having(
            func.count(Job.id) >= MIN_PUBLIC_JOBS
        )
        .having(
            func.count(
                func.distinct(Job.contractor_id)
            ) >= MIN_PUBLIC_CONTRACTORS
        )
        .order_by(
            func.count(Job.id).desc(),
            area,
        )
        .all()
    )

    result["location_demand"] = [
        {
            "location": location_name,
            "jobs": int(job_count),
            "workers_required": int(positions or 0),
        }
        for location_name, job_count, positions
        in location_rows
    ]

    # =====================================================
    # 8. MONTHLY JOB POSTING TRENDS
    # =====================================================

    posting_year = func.extract(
        "year",
        Job.created_at,
    )

    posting_month = func.extract(
        "month",
        Job.created_at,
    )

    posting_rows = (
        jobs.filter(
            Job.created_at.isnot(None)
        )
        .with_entities(
            posting_year,
            posting_month,
            func.count(Job.id),
        )
        .group_by(
            posting_year,
            posting_month,
        )
        .having(
            func.count(Job.id) >= MIN_PUBLIC_JOBS
        )
        .having(
            func.count(
                func.distinct(Job.contractor_id)
            ) >= MIN_PUBLIC_CONTRACTORS
        )
        .order_by(
            posting_year,
            posting_month,
        )
        .all()
    )

    result["job_trends"] = [
        {
            "month": (
                f"{int(year):04d}-"
                f"{int(month):02d}"
            ),
            "jobs_posted": int(job_count),
        }
        for year, month, job_count
        in posting_rows
    ]

    # =====================================================
    # 9. COMPLETED WORK TRENDS
    # =====================================================

    # Group completed jobs by their scheduled job date.
    # This is not the actual completion timestamp.

    work_year = func.extract(
        "year",
        Job.job_date,
    )

    work_month = func.extract(
        "month",
        Job.job_date,
    )

    completed_rows = (
        jobs.filter(
            Job.status == "COMPLETED",
            Job.job_date.isnot(None),
        )
        .with_entities(
            work_year,
            work_month,
            func.count(Job.id),
        )
        .group_by(
            work_year,
            work_month,
        )
        .having(
            func.count(Job.id) >= MIN_PUBLIC_JOBS
        )
        .having(
            func.count(
                func.distinct(Job.contractor_id)
            ) >= MIN_PUBLIC_CONTRACTORS
        )
        .order_by(
            work_year,
            work_month,
        )
        .all()
    )

    result["completed_work_trends"] = [
        {
            "month": (
                f"{int(year):04d}-"
                f"{int(month):02d}"
            ),
            "completed_jobs": int(job_count),
        }
        for year, month, job_count
        in completed_rows
    ]

    return result