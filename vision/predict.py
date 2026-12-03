import hashlib
import json
from pathlib import Path
import numpy as np
from .features import FEATURE_VERSION, model_features


def unavailable(status, reason, version=None):
    return {"status": status, "carryYards": None, "modelVersion": version, "interval": None, "reason": reason}


def predict(result, club, directory):
    if not directory:
        return unavailable(
            "model_unavailable",
            "No evaluated carry model is deployed. Your swing measurements are still available.",
        )
    try:
        return predict_artifact(result, club, Path(directory))
    except (OSError, ValueError, KeyError, TypeError):
        return unavailable(
            "model_unavailable",
            "The configured model could not be verified. Swing measurements are still available.",
        )


def predict_artifact(result, club, directory):
    from xgboost import XGBRegressor

    manifest = json.loads((directory / "manifest.json").read_text())
    version = manifest["version"]
    if manifest.get("featureVersion") != FEATURE_VERSION or not manifest.get("approvedForInference"):
        return unavailable(
            "model_unavailable", "The configured model has not been approved for inference.", version
        )
    checksum = hashlib.sha256((directory / "model.ubj").read_bytes()).hexdigest()
    if checksum != manifest.get("modelSha256"):
        return unavailable("model_unavailable", "The model artifact failed its integrity check.", version)
    if club not in manifest.get("clubs", []):
        return unavailable(
            "out_of_distribution", "This club is not represented in the training data.", version
        )
    features = model_features(result, club)
    names = manifest["features"]
    if (
        result["pose"]["coverage"] < 0.7
        or not result["phases"]
        or any(features.get(name) is None for name in names)
    ):
        return unavailable(
            "insufficient_features",
            "The footage did not provide all measurements required by this model.",
            version,
        )
    for name, limits in manifest["featureRanges"].items():
        if not limits[0] <= features[name] <= limits[1]:
            return unavailable(
                "out_of_distribution", "Measurements fall outside the model's training support.", version
            )
    model = XGBRegressor()
    model.load_model(directory / "model.ubj")
    carry = float(model.predict(np.array([[features[name] for name in names]]))[0])
    if not np.isfinite(carry) or carry <= 0 or carry > 450:
        return unavailable("out_of_distribution", "The model produced an unsupported result.", version)
    interval = None
    calibration = manifest.get("calibration")
    if calibration:
        interval = {
            "lower": max(0, carry - calibration["radiusYards"]),
            "upper": carry + calibration["radiusYards"],
            "coverage": calibration["nominalCoverage"],
        }
    return {
        "status": "available",
        "carryYards": carry,
        "modelVersion": version,
        "interval": interval,
        "reason": "Video-based estimate. Interval coverage is measured on held-out sessions and is not a guarantee for an individual shot.",
    }
