from datetime import date
from flask import Blueprint, jsonify, request
from app.extensions import db
from models.user import User
from models.worker_profile import WorkerProfile
from models.contractor_profile import ContractorProfile
from models.job import Job
from models.rating import Rating
from services.public_analytics_service import get_public_analytics

public_bp = Blueprint("public", __name__, url_prefix="/api/public")

@public_bp.route("/stats", methods=["GET"])
def stats():
    completed_jobs = Job.query.filter_by(status="COMPLETED").count()
    workers = WorkerProfile.query.filter_by(verification_status="verified").count()
    contractors = ContractorProfile.query.count()
    ratings = [r.rating_value for r in Rating.query.all()]
    avg_rating = round(sum(ratings)/len(ratings), 1) if ratings else None
    return jsonify({
        "verified_workers": workers,
        "contractors": contractors,
        "jobs_completed": completed_jobs,
        "average_rating": avg_rating,
        "open_jobs": Job.query.filter(Job.status.in_(["POSTED","MATCHING","APPLICANTS"]), Job.job_date >= date.today()).count(),
    }), 200


# =========================================================
# PUBLIC ANALYTICS
# =========================================================

@public_bp.route("/analytics", methods=["GET"])
def public_analytics():

    # Validate date range
    try:
        days = int(request.args.get("days", "0"))
    except (ValueError, TypeError):
        return jsonify({
            "error": "days must be a valid integer."
        }), 400

    if days not in (0, 7, 30, 90, 180, 365):
        return jsonify({
            "error": (
                "days must be one of "
                "0, 7, 30, 90, 180, 365."
            )
        }), 400

    # Validate skill filter
    skill_id = request.args.get("skill_id")

    if skill_id is not None:
        try:
            skill_id = int(skill_id)

            if skill_id <= 0:
                raise ValueError

        except (ValueError, TypeError):
            return jsonify({
                "error": (
                    "skill_id must be a positive integer."
                )
            }), 400

    # Validate location filter
    location = request.args.get(
        "location", ""
    ).strip()

    if len(location) > 200:
        return jsonify({
            "error": (
                "location must not exceed "
                "200 characters."
            )
        }), 400

    # Retrieve aggregated public analytics
    analytics = get_public_analytics(
        days=days,
        skill_id=skill_id,
        location=location or None,
    )

    response = jsonify(analytics)

    response.headers["Cache-Control"] = "no-store"

    return response, 200
