"""
Worker Analytics for SkillPulse.

Read-only personal analytics scoped to the authenticated worker.
Offered wages are not verified payments.
"""

from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone

from models.worker_profile import WorkerProfile
from models.job_application import JobApplication
from models.job import Job
from models.rating import Rating
from models.availability import Availability
from models.replacement_invitation import ReplacementInvitation


APPLICATION_STATUSES = (
    "PENDING",
    "SELECTED",
    "REJECTED",
    "CONFIRMED",
    "COMPLETED",
    "CANCELLED",
)

INVITATION_STATUSES = (
    "PENDING",
    "ACCEPTED",
    "REJECTED",
    "EXPIRED",
    "CANCELLED",
)


def _percentage(numerator, denominator):
    if not denominator:
        return None

    return round(numerator / denominator * 100, 2)


def _average(values):
    values = [float(value) for value in values if value is not None]

    if not values:
        return None

    return round(sum(values) / len(values), 2)


def _normalise_location(value):
    return str(value or "").strip().lower()


def _utc_naive(value):
    if value is None:
        return None

    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    return value


def get_worker_analytics(
    worker_id,
    days=0,
    skill_id=None,
    location=None,
):
    profile = WorkerProfile.query.filter_by(id=worker_id).first()

    if profile is None:
        raise ValueError("Worker profile not found.")

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    today = date.today()

    cutoff = now - timedelta(days=days) if days else None

    selected_location = _normalise_location(location)

    # =====================================================
    # PERSONAL APPLICATIONS AND REPLACEMENT INVITATIONS
    # =====================================================

    all_applications = (
        JobApplication.query
        .filter_by(worker_id=worker_id)
        .all()
    )

    all_invitations = (
        ReplacementInvitation.query
        .filter_by(worker_id=worker_id)
        .all()
    )

    # Fetch associated jobs once.
    job_ids = {
        application.job_id
        for application in all_applications
    }

    job_ids.update(
        invitation.job_id
        for invitation in all_invitations
    )

    jobs = (
        Job.query.filter(Job.id.in_(job_ids)).all()
        if job_ids else []
    )

    jobs_by_id = {
        job.id: job
        for job in jobs
    }

    def matches_job(job):
        if job is None:
            return False

        if skill_id is not None and job.skill_id != skill_id:
            return False

        if selected_location:
            if _normalise_location(job.area_text) != selected_location:
                return False

        return True

    def matches_date(timestamp):
        if cutoff is None:
            return True

        timestamp = _utc_naive(timestamp)

        return timestamp is not None and timestamp >= cutoff

    applications = [
        application
        for application in all_applications
        if matches_job(jobs_by_id.get(application.job_id))
        and matches_date(application.applied_at)
    ]

    invitations = [
        invitation
        for invitation in all_invitations
        if matches_job(jobs_by_id.get(invitation.job_id))
        and matches_date(invitation.created_at)
    ]

    # =====================================================
    # WORKER PROFILE KPIs
    # =====================================================

    profile_kpis = {
        "verification_status": profile.verification_status,
        "experience_years": round(
            float(profile.experience_years or 0), 2
        ),
        "expected_wage": round(
            float(profile.expected_wage or 0), 2
        ),
        "reliability_score": round(
            float(profile.reliability_score or 0) * 100, 2
        ),
        "registered_skills": len(profile.skills),
        "skills": sorted(skill.name for skill in profile.skills),
        "lifetime_jobs_accepted": profile.jobs_accepted,
        "lifetime_jobs_completed": profile.jobs_completed,
        "lifetime_jobs_cancelled": profile.jobs_cancelled,
    }

    # =====================================================
    # APPLICATION KPIs
    # =====================================================

    counts = Counter(
        application.status
        for application in applications
    )

    total_applications = len(applications)

    selected = counts["SELECTED"]
    confirmed = counts["CONFIRMED"]
    completed = counts["COMPLETED"]

    successful = selected + confirmed + completed

    application_kpis = {
        "total_applications": total_applications,
        "pending_applications": counts["PENDING"],
        "selected_applications": selected,
        "confirmed_assignments": confirmed,
        "active_assignments": selected + confirmed,
        "completed_assignments": completed,
        "rejected_applications": counts["REJECTED"],
        "cancelled_applications": counts["CANCELLED"],
        "successful_applications": successful,
        "selection_rate": _percentage(
            successful,
            total_applications,
        ),
        "completion_rate": _percentage(
            completed,
            total_applications,
        ),
        "average_match_score": _average(
            application.match_score
            for application in applications
        ),
    }

    application_distribution = [
        {
            "status": status,
            "count": counts[status],
        }
        for status in APPLICATION_STATUSES
    ]

    # =====================================================
    # WAGE INTELLIGENCE
    # =====================================================

    offered_wages = [
        float(jobs_by_id[application.job_id].wage)
        for application in applications
    ]

    completed_wages = [
        float(jobs_by_id[application.job_id].wage)
        for application in applications
        if application.status == "COMPLETED"
    ]

    wage_kpis = {
        "average_offered_wage": _average(offered_wages),
        "minimum_offered_wage": (
            round(min(offered_wages), 2)
            if offered_wages else None
        ),
        "maximum_offered_wage": (
            round(max(offered_wages), 2)
            if offered_wages else None
        ),
        "average_completed_job_wage": _average(
            completed_wages
        ),
        "estimated_completed_earnings": round(
            sum(completed_wages), 2
        ),
    }

    # =====================================================
    # SKILL AND LOCATION ANALYSIS
    # =====================================================

    skill_groups = defaultdict(
        lambda: {
            "applications": 0,
            "successful_applications": 0,
            "completed_assignments": 0,
            "wages": [],
            "estimated_earnings": 0.0,
        }
    )

    location_groups = defaultdict(
        lambda: {
            "applications": 0,
            "completed_assignments": 0,
        }
    )

    monthly_applications = Counter()
    monthly_completed_work = Counter()

    for application in applications:

        job = jobs_by_id[application.job_id]

        skill_name = (
            job.skill.name if job.skill else "Unknown"
        )

        area = (
            _normalise_location(job.area_text)
            or "Unspecified"
        )

        skill_group = skill_groups[skill_name]
        location_group = location_groups[area]

        skill_group["applications"] += 1
        skill_group["wages"].append(float(job.wage))

        location_group["applications"] += 1

        if application.status in (
            "SELECTED",
            "CONFIRMED",
            "COMPLETED",
        ):
            skill_group["successful_applications"] += 1

        if application.applied_at:
            month = application.applied_at.strftime("%Y-%m")
            monthly_applications[month] += 1

        if application.status == "COMPLETED":

            skill_group["completed_assignments"] += 1
            skill_group["estimated_earnings"] += float(job.wage)

            location_group["completed_assignments"] += 1

            if job.job_date:
                month = job.job_date.strftime("%Y-%m")
                monthly_completed_work[month] += 1

    skill_analysis = [
        {
            "skill": skill,
            "applications": group["applications"],
            "successful_applications": group[
                "successful_applications"
            ],
            "completed_assignments": group[
                "completed_assignments"
            ],
            "average_offered_wage": _average(group["wages"]),
            "estimated_earnings": round(
                group["estimated_earnings"], 2
            ),
        }
        for skill, group in skill_groups.items()
    ]

    skill_analysis.sort(
        key=lambda row: (-row["applications"], row["skill"])
    )

    location_analysis = [
        {
            "location": area,
            "applications": group["applications"],
            "completed_assignments": group[
                "completed_assignments"
            ],
        }
        for area, group in location_groups.items()
    ]

    location_analysis.sort(
        key=lambda row: (-row["applications"], row["location"])
    )

    application_trends = [
        {
            "month": month,
            "applications": count,
        }
        for month, count in sorted(monthly_applications.items())
    ]

    completed_work_trends = [
        {
            "month": month,
            "completed_assignments": count,
        }
        for month, count in sorted(monthly_completed_work.items())
    ]

    # =====================================================
    # RATINGS RECEIVED
    # =====================================================

    application_ids = [
        application.id
        for application in applications
    ]

    ratings = (
        Rating.query
        .filter(Rating.job_application_id.in_(application_ids))
        .all()
        if application_ids else []
    )

    rating_counts = Counter(
        rating.rating_value
        for rating in ratings
    )

    rating_kpis = {
        "average_rating": _average(
            rating.rating_value
            for rating in ratings
        ),
        "total_ratings": len(ratings),
        "five_star_ratings": rating_counts[5],
    }

    rating_distribution = [
        {
            "rating": stars,
            "count": rating_counts[stars],
        }
        for stars in range(1, 6)
    ]

    # =====================================================
    # AVAILABILITY
    # Independent of job skill and location filters.
    # =====================================================

    availability_query = Availability.query.filter(
        Availability.worker_id == worker_id,
        Availability.available_date <= today,
    )

    if days:
        availability_query = availability_query.filter(
            Availability.available_date >= (
                today - timedelta(days=days - 1)
            ),
        )

    availability_records = availability_query.all()

    available_days = sum(
        1 for entry in availability_records
        if entry.is_available
    )

    unavailable_days = sum(
        1 for entry in availability_records
        if not entry.is_available
    )

    tomorrow = today + timedelta(days=1)

    tomorrow_entry = Availability.query.filter_by(
        worker_id=worker_id,
        available_date=tomorrow,
    ).first()

    availability_kpis = {
        "recorded_days": len(availability_records),
        "available_days": available_days,
        "unavailable_days": unavailable_days,
        "availability_rate": _percentage(
            available_days,
            len(availability_records),
        ),
        "tomorrow_available": (
            bool(tomorrow_entry.is_available)
            if tomorrow_entry is not None else None
        ),
    }

    availability_distribution = [
        {
            "status": "AVAILABLE",
            "count": available_days,
        },
        {
            "status": "UNAVAILABLE",
            "count": unavailable_days,
        },
    ]

    # =====================================================
    # EMERGENCY REPLACEMENT ANALYTICS
    # =====================================================

    invitation_counts = Counter(
        invitation.status
        for invitation in invitations
    )

    replacement_kpis = {
        "total_invitations": len(invitations),
        "accepted_invitations": invitation_counts["ACCEPTED"],
        "pending_invitations": invitation_counts["PENDING"],
        "rejected_invitations": invitation_counts["REJECTED"],
        "expired_invitations": invitation_counts["EXPIRED"],
        "cancelled_invitations": invitation_counts["CANCELLED"],
        "acceptance_rate": _percentage(
            invitation_counts["ACCEPTED"],
            len(invitations),
        ),
    }

    replacement_distribution = [
        {
            "status": status,
            "count": invitation_counts[status],
        }
        for status in INVITATION_STATUSES
    ]

    # =====================================================
    # FILTER OPTIONS
    # Only skills and locations from the worker's own history.
    # =====================================================

    available_skills = {
        job.skill_id: job.skill.name
        for job in jobs
        if job.skill
    }

    available_locations = sorted({
        _normalise_location(job.area_text)
        for job in jobs
        if _normalise_location(job.area_text)
    })

    return {
        "profile_kpis": profile_kpis,
        "application_kpis": application_kpis,
        "wage_kpis": wage_kpis,
        "rating_kpis": rating_kpis,
        "availability_kpis": availability_kpis,
        "replacement_kpis": replacement_kpis,
        "application_distribution": application_distribution,
        "skill_analysis": skill_analysis,
        "location_analysis": location_analysis,
        "application_trends": application_trends,
        "completed_work_trends": completed_work_trends,
        "rating_distribution": rating_distribution,
        "availability_distribution": availability_distribution,
        "replacement_distribution": replacement_distribution,
        "filters": {
            "days": days,
            "skill_id": skill_id,
            "location": selected_location or None,
            "available_skills": [
                {
                    "id": key,
                    "name": name,
                }
                for key, name in sorted(
                    available_skills.items(),
                    key=lambda item: item[1].lower(),
                )
            ],
            "available_locations": available_locations,
        },
    }