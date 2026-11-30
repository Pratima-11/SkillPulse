import copy
import json
import math
import csv
from pathlib import Path

import pytest

import ml.predict as predictor
from ml.training.train_model import predict as training_predict


MODEL_PATH = (
    Path(__file__).resolve().parents[1]
    / "ml"
    / "models"
    / "reliability_model.json"
)


@pytest.fixture
def valid_model():
    return json.loads(MODEL_PATH.read_text(encoding="utf-8"))


@pytest.fixture(autouse=True)
def reset_model_cache(monkeypatch):
    monkeypatch.setattr(predictor, "_model", None)


def load_test_model(tmp_path, monkeypatch, model):
    path = tmp_path / "test_model.json"
    path.write_text(json.dumps(model), encoding="utf-8")

    monkeypatch.setattr(
        predictor.Config, "ML_MODEL_PATH", str(path)
    )

    return predictor._load_model()


def test_valid_model(tmp_path, monkeypatch, valid_model):
    loaded = load_test_model(tmp_path, monkeypatch, valid_model)
    assert loaded == valid_model


def test_model_cache(tmp_path, monkeypatch, valid_model):
    loaded = load_test_model(tmp_path, monkeypatch, valid_model)
    assert predictor._load_model() is loaded


def test_missing_model(tmp_path, monkeypatch):
    monkeypatch.setattr(
        predictor.Config,
        "ML_MODEL_PATH",
        str(tmp_path / "missing.json")
    )

    with pytest.raises(FileNotFoundError):
        predictor._load_model()


@pytest.mark.parametrize("content", [
    "{invalid json",
    "",
    "null",
    "[]",
    '"invalid model"',
])
def test_malformed_model(tmp_path, monkeypatch, content):
    path = tmp_path / "invalid.json"
    path.write_text(content, encoding="utf-8")

    monkeypatch.setattr(
        predictor.Config, "ML_MODEL_PATH", str(path)
    )

    with pytest.raises(ValueError):
        predictor._load_model()


@pytest.mark.parametrize("key", [
    "type", "features", "means",
    "stds", "weights", "bias"
])
def test_missing_parameters(
    tmp_path, monkeypatch, valid_model, key
):
    model = copy.deepcopy(valid_model)
    del model[key]

    with pytest.raises(ValueError):
        load_test_model(tmp_path, monkeypatch, model)


def test_invalid_model_type(
    tmp_path, monkeypatch, valid_model
):
    valid_model["type"] = "unknown_model"

    with pytest.raises(ValueError):
        load_test_model(tmp_path, monkeypatch, valid_model)


def test_invalid_feature_order(
    tmp_path, monkeypatch, valid_model
):
    valid_model["features"].reverse()

    with pytest.raises(ValueError):
        load_test_model(tmp_path, monkeypatch, valid_model)


@pytest.mark.parametrize("key", [
    "means", "stds", "weights"
])
def test_invalid_parameter_length(
    tmp_path, monkeypatch, valid_model, key
):
    valid_model[key].pop()

    with pytest.raises(ValueError):
        load_test_model(tmp_path, monkeypatch, valid_model)


@pytest.mark.parametrize("value", [
    float("nan"),
    float("inf"),
    float("-inf"),
    "invalid",
    None,
    True,
])
def test_invalid_numeric_values(
    tmp_path, monkeypatch, valid_model, value
):
    valid_model["weights"][0] = value

    with pytest.raises(ValueError):
        load_test_model(tmp_path, monkeypatch, valid_model)


@pytest.mark.parametrize("value", [0, -1])
def test_invalid_standard_deviation(
    tmp_path, monkeypatch, valid_model, value
):
    valid_model["stds"][0] = value

    with pytest.raises(ValueError):
        load_test_model(tmp_path, monkeypatch, valid_model)


def test_invalid_bias(
    tmp_path, monkeypatch, valid_model
):
    valid_model["bias"] = float("nan")

    with pytest.raises(ValueError):
        load_test_model(tmp_path, monkeypatch, valid_model)


def test_oversized_model(tmp_path, monkeypatch):
    path = tmp_path / "oversized.json"
    path.write_bytes(
        b" " * (predictor.MAX_MODEL_SIZE + 1)
    )

    monkeypatch.setattr(
        predictor.Config, "ML_MODEL_PATH", str(path)
    )

    with pytest.raises(ValueError):
        predictor._load_model()


def test_invalid_encoding(tmp_path, monkeypatch):
    path = tmp_path / "invalid_encoding.json"
    path.write_bytes(b"\xff\xfe\xff")

    monkeypatch.setattr(
        predictor.Config, "ML_MODEL_PATH", str(path)
    )

    with pytest.raises(ValueError):
        predictor._load_model()


def test_prediction_consistency(valid_model, monkeypatch):
    monkeypatch.setattr(
        predictor.Config, "ML_MODEL_PATH", str(MODEL_PATH)
    )

    dataset_path = (
        MODEL_PATH.parent.parent
        / "data"
        / "reliability_training.csv"
    )

    with dataset_path.open(
        encoding="utf-8", newline=""
    ) as file:
        rows = list(csv.DictReader(file))

    assert len(rows) == 1800

    max_difference = 0.0

    for row in rows:
        features = {
            name: float(row[name])
            for name in valid_model["features"]
        }

        values = [
            features[name]
            for name in valid_model["features"]
        ]

        expected = training_predict(valid_model, values)
        actual = predictor.predict_reliability(features)

        assert math.isfinite(actual)
        assert 0.0 <= actual <= 1.0
        assert actual == pytest.approx(
            expected, rel=0, abs=1e-12
        )

        max_difference = max(
            max_difference, abs(actual - expected)
        )

    print("\nPrediction records verified:", len(rows))
    print("Maximum prediction difference:", max_difference)