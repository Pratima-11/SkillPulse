# pyright: reportCallIssue=false
"""
Worker-facing endpoints.

GET  /api/worker/profile
PUT  /api/worker/profile
POST /api/worker/skills
POST /api/worker/availability
GET  /api/worker/jobs/recommended
GET  /api/worker/applications
GET  /api/worker/dashboard-stats
"""


from models.contractor_profile import ContractorProfile
from datetime import date
from flask import Blueprint, request, jsonify
from flask_jwt_extended import get_jwt_identity

from models.replacement_invitation import ReplacementInvitation
from models.notification import Notification

from app.extensions import db
from app.config import Config
from models.worker_profile import WorkerProfile
from models.skill import Skill
from models.availability import Availability
from models.job import Job
from models.job_application import JobApplication
from utils.decorators import role_required
from utils.validators import (
    ValidationError, validate_positive_number, validate_latitude,
    validate_longitude, validate_date_not_past, require_fields,
)
from services.matching_service import rank_workers_for_job, get_job_vacancies
from services.worker_analytics_service import get_worker_analytics

worker_bp = Blueprint("worker", __name__, url_prefix="/api/worker")



from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from models.worker_profile import WorkerProfile
from models.availability import Availability

def _locked(model, *conditions):
    return db.session.execute(select(model).where(*conditions).with_for_update().execution_options(populate_existing=True)).scalar_one_or_none()

def _booking_error(job, worker):
    selected = db.session.execute(select(JobApplication.id).where(JobApplication.job_id == job.id, JobApplication.status.in_(["SELECTED", "CONFIRMED", "COMPLETED"])).with_for_update()).scalars().all()
    if len(selected) >= job.workers_required:
        return "This job has already reached its worker requirement. No vacancies remain."
    conflict = db.session.execute(select(JobApplication.id).where(JobApplication.worker_id == worker.id, JobApplication.job_id != job.id, JobApplication.status.in_(["SELECTED", "CONFIRMED", "COMPLETED"]), JobApplication.job.has(job_date=job.job_date)).with_for_update().limit(1)).scalar_one_or_none()  # type: ignore
    if conflict is not None:
        return "This worker is already booked for another job on the same date."
    availability = _locked(Availability, Availability.worker_id == worker.id, Availability.available_date == job.job_date)
    if not availability or not availability.is_available:
        return "Worker is unavailable for the job date."
    return None


def _get_current_worker_profile():
    user_id = get_jwt_identity()
    profile = WorkerProfile.query.filter_by(user_id=user_id).first()
    if not profile:
        raise ValidationError("Worker profile not found for this account.")
    return profile


@worker_bp.route("/profile", methods=["GET"])
@role_required("worker")
def get_profile():
    try:
        profile = _get_current_worker_profile()
        return jsonify({"profile": profile.to_dict()}), 200
    except ValidationError as e:
        return jsonify({"error": str(e)}), 404


@worker_bp.route("/profile", methods=["PUT"])
@role_required("worker")
def update_profile():
    """
    Request body (all optional): full_name, phone, latitude, longitude,
    area_text, expected_wage, experience_years
    """
    data = request.get_json(silent=True) or {}
    try:
        profile = _get_current_worker_profile()

        if "full_name" in data:
            profile.full_name = data["full_name"]
        if "phone" in data:
            profile.phone = data["phone"]
        if "area_text" in data:
            profile.area_text = data["area_text"]
        if "latitude" in data:
            profile.latitude = validate_latitude(data["latitude"])
        if "longitude" in data:
            profile.longitude = validate_longitude(data["longitude"])
        if "expected_wage" in data:
            profile.expected_wage = validate_positive_number(data["expected_wage"], "expected_wage")
        if "experience_years" in data:
            profile.experience_years = validate_positive_number(
                data["experience_years"], "experience_years"
            )

        db.session.commit()
        return jsonify({"profile": profile.to_dict()}), 200
    except ValidationError as e:
        db.session.rollback()
        return jsonify({"error": str(e)}), 400


@worker_bp.route("/skills", methods=["POST"])
@role_required("worker")
def update_skills():
    """
    Request body: { "skill_names": ["Painter", "Mason"] }
    Creates any skill that doesn't already exist, then sets the worker's
    skill list to exactly this set (replaces, does not merely append).
    """
    data = request.get_json(silent=True) or {}
    skill_names = data.get("skill_names")
    if not isinstance(skill_names, list) or not skill_names:
        return jsonify({"error": "skill_names must be a non-empty list."}), 400

    try:
        profile = _get_current_worker_profile()
        skills = []
        for name in skill_names:
            name_clean = str(name).strip()
            if not name_clean:
                continue
            skill = Skill.query.filter_by(name=name_clean).first()
            if not skill:
                skill = Skill(name=name_clean)
                db.session.add(skill)
                db.session.flush()
            skills.append(skill)

        profile.skills = skills
        db.session.commit()
        return jsonify({"profile": profile.to_dict()}), 200
    except ValidationError as e:
        db.session.rollback()
        return jsonify({"error": str(e)}), 404


@worker_bp.route("/availability", methods=["POST"])
@role_required("worker")
def set_availability():
    """
    Request body: { "available_date": "2026-09-27", "is_available": true }
    Upserts the availability row for that date.
    """
    data = request.get_json(silent=True) or {}
    try:
        require_fields(data, ["available_date"])
        parsed_date = validate_date_not_past(data["available_date"], "available_date")
        is_available = bool(data.get("is_available", True))

        profile = _get_current_worker_profile()
        profile = _locked(WorkerProfile, WorkerProfile.id == profile.id)
        row = _locked(Availability, Availability.worker_id == profile.id, Availability.available_date == parsed_date)
        if row:
            row.is_available = is_available
        else:
            row = Availability(
                worker_id=profile.id, available_date=parsed_date, is_available=is_available
            )
            db.session.add(row)

        db.session.commit()
        return jsonify({"availability": row.to_dict()}), 200
    except ValidationError as e:
        db.session.rollback()
        return jsonify({"error": str(e)}), 400

    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"error": "Could not update availability. Please retry."}), 409

@worker_bp.route("/availability", methods=["GET"])
@role_required("worker")
def get_availability():
    try:
        profile = _get_current_worker_profile()

        available_date = request.args.get("available_date")
        if not available_date:
            return jsonify({"error": "available_date is required"}), 400

        try:
            parsed_date = date.fromisoformat(available_date)
        except ValueError:
            return jsonify({"error": "Invalid date format. Use YYYY-MM-DD."}), 400

        availability = Availability.query.filter_by(
            worker_id=profile.id,
            available_date=parsed_date,
        ).first()

        return jsonify({
            "availability": availability.to_dict() if availability else None
        }), 200

    except ValidationError as e:
        return jsonify({"error": str(e)}), 404

@worker_bp.route("/jobs/recommended", methods=["GET"])
@role_required("worker")
def recommended_jobs():
    """
    Returns every currently-open job the worker qualifies for, ranked by
    match score, using the same matching engine the contractor side uses
    (run "in reverse" - one worker against many jobs).
    """
    try:
        profile = _get_current_worker_profile()
    except ValidationError as e:
        return jsonify({"error": str(e)}), 404

    open_jobs = Job.query.filter(
    Job.status.in_(["POSTED", "MATCHING", "APPLICANTS"]),
    Job.job_date >= date.today()).all()

    recommendations = []
    for job in open_jobs:
        ranked = rank_workers_for_job(job, [profile], Config.MATCHING_WEIGHTS_PATH)
        if ranked:
            entry = ranked[0]
            job_dict = job.to_dict()
            job_dict["match_score"] = entry["match_score"]
            job_dict["breakdown"] = entry["breakdown"]
            job_dict["reasons"] = entry["reasons"]
            recommendations.append(job_dict)

    recommendations.sort(key=lambda j: j["match_score"], reverse=True)
    return jsonify({"jobs": recommendations}), 200


@worker_bp.route("/applications", methods=["GET"])
@role_required("worker")
def my_applications():
    """Optional query param: ?status=PENDING|SELECTED|... to filter."""
    try:
        profile = _get_current_worker_profile()
    except ValidationError as e:
        return jsonify({"error": str(e)}), 404

    query = JobApplication.query.filter_by(worker_id=profile.id)
    status_filter = request.args.get("status")
    if status_filter:
        query = query.filter_by(status=status_filter.upper())

    applications = query.order_by(JobApplication.applied_at.desc()).all()
    result = []
    for app in applications:
        d = app.to_dict()
        d["job"] = app.job.to_dict()
        result.append(d)
    return jsonify({"applications": result}), 200


@worker_bp.route("/dashboard-stats", methods=["GET"])
@role_required("worker")
def dashboard_stats():
    try:
        profile = _get_current_worker_profile()
    except ValidationError as e:
        return jsonify({"error": str(e)}), 404

    accepted = JobApplication.query.filter_by(worker_id=profile.id, status="SELECTED").count()
    completed = JobApplication.query.filter_by(worker_id=profile.id, status="COMPLETED").count()
    available_jobs_count = Job.query.filter(
        Job.status.in_(["POSTED", "MATCHING", "APPLICANTS"]), Job.job_date >= date.today()
    ).count()

    return jsonify({
        "available_jobs": available_jobs_count,
        "accepted_jobs": accepted,
        "completed_jobs": completed,
        "average_rating": round(profile.average_rating, 2),
        "reliability_score": round(profile.reliability_score, 3),
    }), 200



@worker_bp.route("/replacement-invitations", methods=["GET"])
@role_required("worker")
def my_replacement_invitations():
    try:
        profile = _get_current_worker_profile()
    except ValidationError as e:
        return jsonify({"error": str(e)}), 404

    invitations = ReplacementInvitation.query.filter_by(
        worker_id=profile.id,
        status="PENDING",
    ).order_by(ReplacementInvitation.created_at.desc()).all()

    result = []
    for invitation in invitations:
        item = invitation.to_dict()
        job = Job.query.get(invitation.job_id)
        item["job"] = job.to_dict() if job else None
        result.append(item)

    return jsonify({"invitations": result}), 200


@worker_bp.route(
    "/replacement-invitations/<int:invitation_id>/reject",
    methods=["POST"],
)
@role_required("worker")
def reject_replacement_invitation(invitation_id):
    try:
        profile = _get_current_worker_profile()
    except ValidationError as e:
        return jsonify({"error": str(e)}), 404

    invitation = ReplacementInvitation.query.filter_by(
        id=invitation_id,
        worker_id=profile.id,
        status="PENDING",
    ).first()

    if not invitation:
        return jsonify({"error": "Pending invitation not found."}), 404

    from datetime import datetime, timezone

    expires_at = invitation.expires_at

    if expires_at and expires_at.tzinfo is None:

        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if expires_at and expires_at <= datetime.now(timezone.utc):
        invitation.status = "EXPIRED"
        db.session.commit()
        return jsonify({"error": "This invitation has expired."}), 410

    invitation.status = "REJECTED"
    invitation.responded_at = datetime.now(timezone.utc)

    contractor = db.session.get(ContractorProfile, invitation.contractor_id)
    if contractor:
        db.session.add(Notification(
            user_id=contractor.user_id,
            message=f"Worker #{profile.id} rejected the replacement invitation for job #{invitation.job_id}.",
            notif_type="REPLACEMENT_RESPONSE",
        ))

    db.session.commit()
    return jsonify({
        "message": "Replacement invitation rejected.",
        "invitation": invitation.to_dict(),
    }), 200



@worker_bp.route(
    "/replacement-invitations/<int:invitation_id>/accept",
    methods=["POST"],
)
@role_required("worker")
def accept_replacement_invitation(invitation_id):
    from datetime import datetime, timezone
    from sqlalchemy import select
    from sqlalchemy.exc import SQLAlchemyError

    try:
        profile = _get_current_worker_profile()
    except ValidationError as e:
        return jsonify({"error": str(e)}), 404

    try:
        # Lock the job row so concurrent acceptances serialize on databases
        # that support SELECT ... FOR UPDATE (including MySQL/InnoDB).
        invitation = ReplacementInvitation.query.filter_by(
            id=invitation_id,
            worker_id=profile.id,
            status="PENDING",
        ).first()

        if not invitation:
            return jsonify({"error": "Pending invitation not found."}), 404

        job = db.session.execute(
            select(Job)
            .where(Job.id == invitation.job_id)
            .with_for_update().execution_options(populate_existing=True)
        ).scalar_one_or_none()

        if not job or job.status not in (
            "MATCHING",
            "APPLICANTS",
            "WORKER_SELECTED",
            "CONFIRMED",
            "IN_PROGRESS",
        ):
            db.session.rollback()
            return jsonify({
                "error": "This job is not eligible for replacement acceptance."
            }), 409

        profile = _locked(WorkerProfile, WorkerProfile.id == profile.id)

        # Reload and lock the invitation too.
        locked_invitation = db.session.execute(
            select(ReplacementInvitation)
            .where(
                ReplacementInvitation.id == invitation_id,
                ReplacementInvitation.worker_id == profile.id,
                ReplacementInvitation.status == "PENDING",
            )
            .with_for_update().execution_options(populate_existing=True)
        ).scalar_one_or_none()

        if not locked_invitation:
            db.session.rollback()
            return jsonify({"error": "This invitation has already been handled."}), 409

        expires_at = locked_invitation.expires_at

        if expires_at and expires_at.tzinfo is None:

            expires_at = expires_at.replace(tzinfo=timezone.utc)

        if expires_at and expires_at <= datetime.now(timezone.utc):
            locked_invitation.status = "EXPIRED"
            locked_invitation.responded_at = datetime.now(timezone.utc)
            db.session.commit()
            return jsonify({"error": "This invitation has expired."}), 410

        error = _booking_error(job, profile)
        if error:
            db.session.rollback()
            return jsonify({"error": error}), 409

        existing_application = _locked(JobApplication, JobApplication.job_id == job.id, JobApplication.worker_id == profile.id)

        if existing_application and existing_application.status != "PENDING":
            db.session.rollback()
            return jsonify({
                "error": f"You already have an application in status {existing_application.status}."
            }), 409

        locked_invitation.status = "ACCEPTED"
        locked_invitation.responded_at = datetime.now(timezone.utc)

        if existing_application:
            # Reuse the worker's existing pending application. The table has
            # a unique (job_id, worker_id) constraint, so inserting another
            # row would fail for workers who had already applied.
            application = existing_application
            application.status = "SELECTED"
            application.match_score = locked_invitation.match_score or 0.0
            application.score_breakdown = locked_invitation.score_breakdown
        else:
            application = JobApplication(
                job_id=job.id,
                worker_id=profile.id,
                match_score=locked_invitation.match_score or 0.0,
                score_breakdown=locked_invitation.score_breakdown,
                status="SELECTED",
            )
            db.session.add(application)
        profile.jobs_accepted += 1
        contractor = db.session.get(ContractorProfile, locked_invitation.contractor_id)
        if contractor:
            db.session.add(Notification(
                user_id=contractor.user_id,
                                               message=f"Worker #{profile.id} accepted the replacement invitation for job #{job.id}.",
                notif_type="REPLACEMENT_RESPONSE",
            ))

        db.session.commit()

        return jsonify({
            "message": "Replacement invitation accepted.",
            "invitation": locked_invitation.to_dict(),
            "application": application.to_dict(),
        }), 200

    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"error": "Could not accept invitation. Please retry."}), 409


# =========================================================
# WORKER ANALYTICS
# =========================================================

@worker_bp.route("/analytics", methods=["GET"])
@role_required("worker")
def worker_analytics():
    try:
        profile = _get_current_worker_profile()
    except ValidationError as e:
        return jsonify({"error": str(e)}), 404

    try:
        days = int(request.args.get("days", "0"))
    except (ValueError, TypeError):
        return jsonify({
            "error": "days must be a valid integer."
        }), 400

    if days not in (0, 7, 30, 90, 180, 365):
        return jsonify({
            "error": "days must be one of 0, 7, 30, 90, 180, 365."
        }), 400

    skill_id = request.args.get("skill_id")

    if skill_id is not None:
        try:
            skill_id = int(skill_id)
            if skill_id <= 0:
                raise ValueError
        except (ValueError, TypeError):
            return jsonify({
                "error": "skill_id must be a positive integer."
            }), 400

    location = request.args.get("location", "").strip()

    if len(location) > 200:
        return jsonify({
            "error": "location must not exceed 200 characters."
        }), 400

    analytics = get_worker_analytics(
        worker_id=profile.id,
        days=days,
        skill_id=skill_id,
        location=location or None,
    )

    return jsonify(analytics), 200
