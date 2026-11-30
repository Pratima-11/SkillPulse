# SkillPulse Reliability Model Card

## Purpose
Estimate the probability that a worker meets a synthetic
reliability label used by the matching engine.

## Training Data
`ml/data/reliability_training.csv` contains 1,800 generated
worker-history scenarios. It is synthetic development data,
not real SkillPulse user data.

- Training records: 1,440
- Testing records: 360
- Random seed: 20260927

## Features
- jobs_completed
- jobs_accepted
- jobs_cancelled
- average_rating
- experience_years

## Model
A reproducible logistic-regression classifier trained by
`ml/training/train_model.py`.

Inputs are standardized using training-set statistics.
The saved model is `ml/models/reliability_model.json`.

## Evaluation

| Metric | Result |
|---|---:|
| Accuracy | 91.39% |
| Precision | 91.87% |
| Recall | 95.36% |
| F1-score | 93.58% |

The generated `ml/models/metrics.json` contains test-set
evaluation metrics and confusion-matrix counts.

These metrics describe only the synthetic dataset and
must not be presented as production performance.

## Integration
`services/matching_service.py` calls
`ml.predict.predict_reliability()`.

If the model is unavailable, the application falls back
to the transparent rule-based reliability calculation.

## Model Serialization and Security
The model uses JSON serialization instead of pickle
to eliminate unsafe pickle deserialization.

Implemented security controls:
- Model type validation.
- Feature-order validation.
- Required parameter validation.
- Parameter dimension validation.
- Finite numeric value validation.
- Positive standard deviation validation.
- Maximum model file size of 64 KB.
- Invalid JSON and encoding rejection.

## Security Validation
Validation date: 30 November 2026.

- Dedicated ML security tests: 31 passed.
- Prediction consistency: 1,800 records verified.
- Maximum prediction difference: 2.7755575615628914e-16.
- Bandit high-severity findings: 0.
- Bandit medium-severity findings: 0.
- Bandit low-severity findings: 1.

The remaining B311 finding relates to reproducible
synthetic data generation, not cryptographic operations.

## Limitations
- Synthetic data does not represent actual worker behaviour.
- Real-world reliability performance remains unverified.
- Retraining with consented historical worker outcomes
  is recommended before production deployment.
- JSON serialization does not guarantee model authenticity
  or prevent unauthorized parameter modification.