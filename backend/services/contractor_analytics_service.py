
"""
SkillPulse Contractor Analytics.

Read-only analytics restricted to an individual contractor.
No database schema changes required.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import func

from app.extensions import db
from models.job import Job, JOB_STATUSES
from models.job_application import JobApplication, APPLICATION_STATUSES
from models.skill import Skill
from models.rating import Rating
from models.replacement_invitation import ReplacementInvitation

from services.analytics_service import rounded, percentage


def get_contractor_analytics(
    contractor_id,
    days=0,
    skill_id=None,
    location=None,
):
    """Return analytics for the authenticated contractor's jobs."""

    # 1. Restrict all job queries to the current contractor

    owned_jobs = Job.query.filter(
        Job.contractor_id == contractor_id
    )

    jobs = owned_jobs

    area = func.lower(func.trim(Job.area_text))

    if days > 0:
        cutoff = datetime.now(timezone.utc) - timedelta(days=days)
        jobs = jobs.filter(Job.created_at >= cutoff)

    if skill_id is not None:
        jobs = jobs.filter(Job.skill_id == skill_id)

    if location:
        jobs = jobs.filter(area == location.strip().lower())

    # 2. Job performance

    status_counts = dict(
        jobs.with_entities(
            Job.status,
            func.count(Job.id),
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
            "count": status_counts.get(status, 0),
        }
        for status in JOB_STATUSES
    ]

    # 3. Recruitment and application performance

    filtered_job_ids = jobs.with_entities(Job.id)

    applications = JobApplication.query.filter(
        JobApplication.job_id.in_(filtered_job_ids)
    )

    application_counts = dict(
        applications.with_entities(
            JobApplication.status,
            func.count(JobApplication.id),
        )
        .group_by(JobApplication.status)
        .all()
    )

    total_applications = sum(application_counts.values())

    pending_applications = application_counts.get("PENDING", 0)

    selected_workers = application_counts.get("SELECTED", 0)

    confirmed_workers = application_counts.get("CONFIRMED", 0)

    completed_assignments = application_counts.get("COMPLETED", 0)

    successful_applications = (
        selected_workers
        + confirmed_workers
        + completed_assignments
    )

    unique_workers = applications.with_entities(
        func.count(func.distinct(JobApplication.worker_id))
    ).scalar() or 0

    average_match_score = applications.with_entities(
        func.avg(JobApplication.match_score)
    ).scalar()

    application_distribution = [
        {
            "status": status,
            "count": application_counts.get(status, 0),
        }
        for status in APPLICATION_STATUSES
    ]

    # 4. Skill demand and offered wage analysis

    skill_rows = (
        jobs.join(Skill, Job.skill_id == Skill.id)
        .with_entities(
            Skill.name,
            func.count(Job.id),
            func.sum(Job.workers_required),
            func.avg(Job.wage),
            func.min(Job.wage),
            func.max(Job.wage),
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
            "workers_required": int(required or 0),
        })

        wage_analysis.append({
            "skill": name,
            "average_wage": rounded(avg),
            "minimum_wage": rounded(minimum),
            "maximum_wage": rounded(maximum),
            "sample_size": int(count),
        })

    average_offered_wage = jobs.with_entities(
        func.avg(Job.wage)
    ).scalar()

    # Estimated wage commitment for all requested positions.
    # This is not actual expenditure or verified payment.

    estimated_wage_commitment = jobs.filter(
        Job.status != "CANCELLED"
    ).with_entities(
        func.sum(Job.wage * Job.workers_required)
    ).scalar() or 0

    # 5. Location-wise demand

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
        .order_by(func.count(Job.id).desc())
        .all()
    )

    location_demand = [
        {
            "location": name,
            "jobs": int(count),
            "workers_required": int(required or 0),
        }
        for name, count, required in location_rows
    ]

    # 6. Monthly hiring trends

    year = func.extract("year", Job.created_at)
    month = func.extract("month", Job.created_at)

    trend_rows = (
        jobs.filter(Job.created_at.isnot(None))
        .with_entities(
            year,
            month,
            func.count(Job.id),
        )
        .group_by(year, month)
        .order_by(year, month)
        .all()
    )

    job_trends = [
        {
            "month": f"{int(y):04d}-{int(m):02d}",
            "jobs_posted": int(count),
        }
        for y, m, count in trend_rows
    ]

    # 7. Emergency replacement analytics

    invitations = ReplacementInvitation.query.filter(
        ReplacementInvitation.contractor_id == contractor_id,
        ReplacementInvitation.job_id.in_(filtered_job_ids),
    )

    invitation_counts = dict(
        invitations.with_entities(
            ReplacementInvitation.status,
            func.count(ReplacementInvitation.id),
        )
        .group_by(ReplacementInvitation.status)
        .all()
    )

    total_invitations = sum(invitation_counts.values())

    accepted_invitations = invitation_counts.get("ACCEPTED", 0)

    replacement_distribution = [
        {
            "status": status,
            "count": invitation_counts.get(status, 0),
        }
        for status in (
            "PENDING",
            "ACCEPTED",
            "REJECTED",
            "EXPIRED",
            "CANCELLED",
        )
    ]

    # 8. Worker rating analytics

    rating_query = (
        db.session.query(Rating)
        .join(
            JobApplication,
            Rating.job_application_id == JobApplication.id,
        )
        .filter(
            JobApplication.job_id.in_(filtered_job_ids)
        )
    )

    average_rating = rating_query.with_entities(
        func.avg(Rating.rating_value)
    ).scalar()

    total_ratings = rating_query.count()

    # 9. Contractor-specific filter options

    skills = (
        owned_jobs.join(Skill, Job.skill_id == Skill.id)
        .with_entities(Skill.id, Skill.name)
        .distinct()
        .order_by(Skill.name)
        .all()
    )

    filter_locations = (
        owned_jobs.filter(
            Job.area_text.isnot(None),
            func.trim(Job.area_text) != "",
        )
        .with_entities(area)
        .distinct()
        .order_by(area)
        .all()
    )

    # 10. Final analytics response

    return {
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
            "average_match_score": rounded(average_match_score),
        },

        "recruitment_kpis": {
            "pending_applications": pending_applications,
            "selected_workers": selected_workers,
            "confirmed_workers": confirmed_workers,
            "completed_assignments": completed_assignments,
            "successful_applications": successful_applications,
            "unique_applicants": int(unique_workers),
            "recruitment_success_rate": percentage(
                successful_applications, total_applications
            ),
            "rejected_applications": application_counts.get(
                "REJECTED", 0
            ),
            "cancelled_applications": application_counts.get(
                "CANCELLED", 0
            ),
        },

        "wage_kpis": {
            "average_offered_wage": rounded(
                average_offered_wage
            ),
            "estimated_wage_commitment": rounded(
                estimated_wage_commitment
            ),
        },

        "replacement_kpis": {
            "total_invitations": total_invitations,
            "accepted_invitations": accepted_invitations,
            "pending_invitations": invitation_counts.get(
                "PENDING", 0
            ),
            "rejected_invitations": invitation_counts.get(
                "REJECTED", 0
            ),
            "expired_invitations": invitation_counts.get(
                "EXPIRED", 0
            ),
            "cancelled_invitations": invitation_counts.get(
                "CANCELLED", 0
            ),
            "acceptance_rate": percentage(
                accepted_invitations, total_invitations
            ),
        },

        "rating_kpis": {
            "average_rating": rounded(average_rating),
            "total_ratings": total_ratings,
        },

        "job_status_distribution": job_status_distribution,
        "application_distribution": application_distribution,
        "replacement_distribution": replacement_distribution,
        "skill_demand": skill_demand,
        "wage_analysis": wage_analysis,
        "location_demand": location_demand,
        "job_trends": job_trends,

        "filters": {
            "days": days,
            "skill_id": skill_id,
            "location": location,
            "available_skills": [
                {"id": row[0], "name": row[1]}
                for row in skills
            ],
            "available_locations": [
                row[0] for row in filter_locations
            ],
        },
    }
