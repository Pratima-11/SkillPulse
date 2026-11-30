
"""
SkillPulse Admin Analytics.

Read-only aggregation of existing database records.
No database schema changes required.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import func

from app.extensions import db
from models.job import Job, JOB_STATUSES
from models.job_application import JobApplication, APPLICATION_STATUSES
from models.worker_profile import WorkerProfile
from models.contractor_profile import ContractorProfile
from models.user import User
from models.skill import Skill
from models.rating import Rating


def rounded(value):
    return round(float(value), 2) if value is not None else None


def percentage(numerator, denominator):
    return rounded(numerator * 100 / denominator) if denominator else None


def get_admin_analytics(days=0, skill_id=None, location=None):
    """Return platform KPIs and filtered job analytics."""

    jobs = Job.query
    area = func.lower(func.trim(Job.area_text))

    # Dashboard filters
    if days > 0:
        cutoff = datetime.now(timezone.utc) - timedelta(days=days)
        jobs = jobs.filter(Job.created_at >= cutoff)

    if skill_id is not None:
        jobs = jobs.filter(Job.skill_id == skill_id)

    if location:
        jobs = jobs.filter(area == location.strip().lower())

    # 1. Platform-wide workforce KPIs

    total_workers = WorkerProfile.query.count()

    verified_workers = WorkerProfile.query.filter_by(
        verification_status="verified"
    ).count()

    total_contractors = ContractorProfile.query.count()

    active_contractors = (
        ContractorProfile.query
        .join(User, ContractorProfile.user_id == User.id)
        .filter(User.is_active.is_(True))
        .count()
    )

    average_rating = db.session.query(
        func.avg(Rating.rating_value)
    ).scalar()

    average_reliability = db.session.query(
        func.avg(WorkerProfile.reliability_score)
    ).scalar()

    average_experience = db.session.query(
        func.avg(WorkerProfile.experience_years)
    ).scalar()

    # 2. Job status distribution

    status_counts = dict(
        jobs.with_entities(
            Job.status,
            func.count(Job.id)
        )
        .group_by(Job.status)
        .all()
    )

    total_jobs = sum(status_counts.values())
    completed_jobs = status_counts.get("COMPLETED", 0)
    cancelled_jobs = status_counts.get("CANCELLED", 0)

    active_jobs = sum(
        status_counts.get(status, 0)
        for status in JOB_STATUSES
        if status not in ("COMPLETED", "CANCELLED")
    )

    total_positions = jobs.with_entities(
        func.sum(Job.workers_required)
    ).scalar() or 0

    job_status_distribution = [
        {
            "status": status,
            "count": status_counts.get(status, 0)
        }
        for status in JOB_STATUSES
    ]

    # 3. Skill demand and offered wages

    skill_rows = (
        jobs.join(Skill, Job.skill_id == Skill.id)
        .with_entities(
            Skill.name,
            func.count(Job.id),
            func.sum(Job.workers_required),
            func.avg(Job.wage),
            func.min(Job.wage),
            func.max(Job.wage)
        )
        .group_by(Skill.id, Skill.name)
        .order_by(func.sum(Job.workers_required).desc())
        .all()
    )

    skill_demand = []
    wage_analysis = []

    for name, count, required, avg, minimum, maximum in skill_rows:

        skill_demand.append({
            "skill": name,
            "jobs": int(count),
            "workers_required": int(required or 0)
        })

        wage_analysis.append({
            "skill": name,
            "average_wage": rounded(avg),
            "minimum_wage": rounded(minimum),
            "maximum_wage": rounded(maximum),
            "sample_size": int(count)
        })

    # 4. Location-wise demand

    location_rows = (
        jobs.filter(
            Job.area_text.isnot(None),
            func.trim(Job.area_text) != ""
        )
        .with_entities(
            area,
            func.count(Job.id),
            func.sum(Job.workers_required)
        )
        .group_by(area)
        .order_by(func.count(Job.id).desc())
        .all()
    )

    location_demand = [
        {
            "location": name,
            "jobs": int(count),
            "workers_required": int(required or 0)
        }
        for name, count, required in location_rows
    ]

    # 5. Monthly job posting trends

    year = func.extract("year", Job.created_at)
    month = func.extract("month", Job.created_at)

    trend_rows = (
        jobs.filter(Job.created_at.isnot(None))
        .with_entities(
            year,
            month,
            func.count(Job.id)
        )
        .group_by(year, month)
        .order_by(year, month)
        .all()
    )

    job_trends = [
        {
            "month": f"{int(y):04d}-{int(m):02d}",
            "jobs_posted": int(count)
        }
        for y, m, count in trend_rows
    ]

    # 6. Application and matching analytics

    filtered_job_ids = jobs.with_entities(Job.id)

    applications = JobApplication.query.filter(
        JobApplication.job_id.in_(filtered_job_ids)
    )

    application_counts = dict(
        applications.with_entities(
            JobApplication.status,
            func.count(JobApplication.id)
        )
        .group_by(JobApplication.status)
        .all()
    )

    total_applications = sum(application_counts.values())

    completed_assignments = application_counts.get(
        "COMPLETED", 0
    )

    average_match_score = applications.with_entities(
        func.avg(JobApplication.match_score)
    ).scalar()

    application_distribution = [
        {
            "status": status,
            "count": application_counts.get(status, 0)
        }
        for status in APPLICATION_STATUSES
    ]

    # 7. Worker verification distribution

    verification_counts = dict(
        db.session.query(
            WorkerProfile.verification_status,
            func.count(WorkerProfile.id)
        )
        .group_by(WorkerProfile.verification_status)
        .all()
    )

    verification_distribution = [
        {
            "status": status,
            "count": verification_counts.get(status, 0)
        }
        for status in ("verified", "pending", "rejected")
    ]

    # 8. Dashboard filter options

    skills = Skill.query.order_by(Skill.name).all()

    filter_locations = (
        db.session.query(area)
        .filter(
            Job.area_text.isnot(None),
            func.trim(Job.area_text) != ""
        )
        .distinct()
        .order_by(area)
        .all()
    )

    # 9. Final dashboard response

    return {
        "platform_kpis": {
            "total_workers": total_workers,
            "verified_workers": verified_workers,
            "verification_rate": percentage(
                verified_workers, total_workers
            ),
            "total_contractors": total_contractors,
            "active_contractors": active_contractors,
            "average_rating": rounded(average_rating),
            "average_experience": rounded(average_experience),
            "average_reliability": (
                rounded(average_reliability * 100)
                if average_reliability is not None
                else None
            )
        },

        "job_kpis": {
            "total_jobs": total_jobs,
            "active_jobs": active_jobs,
            "completed_jobs": completed_jobs,
            "cancelled_jobs": cancelled_jobs,
            "total_positions": int(total_positions),
            "completion_rate": percentage(
                completed_jobs, total_jobs
            ),
            "cancellation_rate": percentage(
                cancelled_jobs, total_jobs
            ),
            "total_applications": total_applications,
            "completed_assignments": completed_assignments,
            "average_match_score": rounded(average_match_score)
        },

        "job_status_distribution": job_status_distribution,
        "skill_demand": skill_demand,
        "wage_analysis": wage_analysis,
        "location_demand": location_demand,
        "job_trends": job_trends,
        "application_distribution": application_distribution,
        "verification_distribution": verification_distribution,

        "filters": {
            "days": days,
            "skill_id": skill_id,
            "location": location,
            "available_skills": [
                {"id": skill.id, "name": skill.name}
                for skill in skills
            ],
            "available_locations": [
                row[0] for row in filter_locations
            ]
        }
    }
