"""Securely load and serve the trained SkillPulse reliability model."""

import json
import math
import os

from app.config import Config

_model = None

EXPECTED_FEATURES = [
    "jobs_completed",
    "jobs_accepted",
    "jobs_cancelled",
    "average_rating",
    "experience_years",
]

MAX_MODEL_SIZE = 64 * 1024


def _sigmoid(z):
    z = max(-30.0, min(30.0, z))
    return 1.0 / (1.0 + math.exp(-z))


def _is_valid_number(value):
    try:
        return (
            type(value) in (int, float)
            and math.isfinite(value)
        )
    except OverflowError:
        return False


def _validate_model(model):
    if not isinstance(model, dict):
        raise ValueError("Invalid reliability model format.")

    if model.get("type") != "logistic_regression":
        raise ValueError("Unsupported reliability model type.")

    if model.get("features") != EXPECTED_FEATURES:
        raise ValueError("Invalid reliability model features.")

    for key in ("means", "stds", "weights"):
        values = model.get(key)

        if not isinstance(values, list):
            raise ValueError(f"Invalid model parameter: {key}")

        if len(values) != len(EXPECTED_FEATURES):
            raise ValueError(f"Invalid parameter length: {key}")

        if not all(_is_valid_number(v) for v in values):
            raise ValueError(f"Invalid numeric values: {key}")

    if any(std <= 0 for std in model["stds"]):
        raise ValueError("Standard deviations must be positive.")

    if not _is_valid_number(model.get("bias")):
        raise ValueError("Invalid model bias.")

    return model


def _load_model():
    global _model

    if _model is None:
        path = Config.ML_MODEL_PATH

        if not os.path.isfile(path):
            raise FileNotFoundError(
                "Reliability model not found. "
                "Run ml/training/train_model.py."
            )

        with open(path, "rb") as f:
            raw = f.read(MAX_MODEL_SIZE + 1)

        if len(raw) > MAX_MODEL_SIZE:
            raise ValueError("Reliability model file is too large.")

        try:
            model = json.loads(raw.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise ValueError(
                "Invalid reliability model JSON."
            ) from exc

        _model = _validate_model(model)

    return _model


def predict_reliability(features: dict) -> float:
    model = _load_model()

    values = [
        float(features[name])
        for name in model["features"]
    ]

    z = model.get("bias", 0.0)

    for value, mean, std, weight in zip(
        values,
        model["means"],
        model["stds"],
        model["weights"],
    ):
        z += ((value - mean) / (std or 1.0)) * weight

    return max(0.0, min(1.0, _sigmoid(z)))