"""Session-disjoint training, split conformal calibration, and untouched test evaluation."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re

import numpy as np
from sklearn.model_selection import GroupShuffleSplit
from xgboost import XGBRegressor

from .features import BALL_FEATURES, CLUBS, FEATURE_VERSION, POSE_FEATURES


def split_sessions(rows):
    groups = np.array([row["session_id"] for row in rows])
    if len(set(groups)) < 12 or len(rows) < 100:
        raise ValueError("At least 100 labeled swings across 12 recording sessions are required.")
    indices = np.arange(len(rows))
    training, other = next(
        GroupShuffleSplit(n_splits=1, test_size=0.4, random_state=42).split(indices, groups=groups)
    )
    calibration_local, test_local = next(
        GroupShuffleSplit(n_splits=1, test_size=0.5, random_state=43).split(other, groups=groups[other])
    )
    return training, other[calibration_local], other[test_local]


def metrics(actual, predicted):
    return {
        "maeYards": float(np.mean(np.abs(actual - predicted))),
        "rmseYards": float(np.sqrt(np.mean((actual - predicted) ** 2))),
        "shots": len(actual),
    }


def new_model():
    return XGBRegressor(
        n_estimators=200,
        max_depth=3,
        learning_rate=0.04,
        subsample=0.8,
        colsample_bytree=0.8,
        objective="reg:squarederror",
        random_state=42,
        n_jobs=2,
    )


def train(rows, output, version, feature_set):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}", version):
        raise ValueError("Use a simple immutable model version.")
    for row in rows:
        if (
            row.get("featureVersion") != FEATURE_VERSION
            or row.get("consent") is not True
            or not row.get("label_source")
        ):
            raise ValueError(
                "All records must use the current feature schema and have consent and label provenance."
            )
        if (
            row.get("club") not in CLUBS
            or not row.get("session_id")
            or not 1 <= float(row["carry_yards"]) <= 450
        ):
            raise ValueError("Invalid club, session, or carry label.")
    club_features = [f"club_{club}" for club in CLUBS]
    pose_names = POSE_FEATURES + club_features
    rows = [
        row
        for row in rows
        if all(
            row["features"].get(name) is not None and math.isfinite(row["features"][name])
            for name in pose_names
        )
    ]
    training, calibration, testing = split_sessions(rows)
    labels = np.array([row["carry_yards"] for row in rows], dtype=float)
    baseline = np.full(len(testing), float(np.mean(labels[training])))
    report = {"averageBaseline": metrics(labels[testing], baseline)}
    chosen = None
    for key, names in [("pose", pose_names), ("pose_ball", pose_names + BALL_FEATURES)]:
        valid = np.array(
            [
                all(
                    row["features"].get(name) is not None and math.isfinite(row["features"][name])
                    for name in names
                )
                for row in rows
            ]
        )
        train_ids = training[valid[training]]
        cal_ids = calibration[valid[calibration]]
        test_ids = testing[valid[testing]]
        if len(train_ids) < 40 or len(cal_ids) < 20 or len(test_ids) < 20:
            report[key] = {"status": "insufficient_complete_features"}
            continue
        matrix = np.array(
            [[row["features"].get(name, np.nan) for name in names] for row in rows], dtype=float
        )
        model = new_model()
        model.fit(matrix[train_ids], labels[train_ids])
        predicted = model.predict(matrix[test_ids])
        scores = metrics(labels[test_ids], predicted)
        scores["matchedBaseline"] = metrics(
            labels[test_ids], np.full(len(test_ids), np.mean(labels[train_ids]))
        )
        residuals = np.abs(labels[cal_ids] - model.predict(matrix[cal_ids]))
        level = min(1.0, math.ceil((len(residuals) + 1) * 0.9) / len(residuals))
        radius = float(np.quantile(residuals, level, method="higher"))
        scores["intervalTestCoverage"] = float(np.mean(np.abs(labels[test_ids] - predicted) <= radius))
        scores["trainSessions"] = len({rows[i]["session_id"] for i in train_ids})
        scores["testSessions"] = len({rows[i]["session_id"] for i in test_ids})
        scores["calibrationShots"] = len(cal_ids)
        report[key] = scores
        if key == feature_set:
            chosen = (model, names, matrix, train_ids, radius, scores)
    if chosen is None:
        raise ValueError("The selected feature set has too few complete examples in the session splits.")
    model, names, matrix, train_ids, radius, scores = chosen
    target = output / version
    target.mkdir(parents=True, exist_ok=False)
    model.save_model(target / "model.ubj")
    checksum = hashlib.sha256((target / "model.ubj").read_bytes()).hexdigest()
    manifest = {
        "version": version,
        "featureVersion": FEATURE_VERSION,
        "features": names,
        "approvedForInference": False,
        "modelSha256": checksum,
        "featureSet": feature_set,
        "clubs": sorted({rows[i]["club"] for i in train_ids}),
        "featureRanges": {
            name: [float(np.min(matrix[train_ids, col])), float(np.max(matrix[train_ids, col]))]
            for col, name in enumerate(names)
            if not name.startswith("club_")
        },
        "calibration": {
            "radiusYards": radius,
            "nominalCoverage": 0.9,
            "method": "session-disjoint split conformal",
            "testCoverage": scores["intervalTestCoverage"],
        },
        "evaluation": report,
        "splits": {
            key: sorted({rows[i]["session_id"] for i in ids})
            for key, ids in [("training", training), ("calibration", calibration), ("testing", testing)]
        },
        "limitations": [
            "Session separation does not guarantee golfer separation.",
            "Conformal coverage depends on exchangeability and does not guarantee individual shot accuracy.",
            "Dataset provenance and representativeness require human review.",
        ],
    }
    (target / "manifest.json").write_text(json.dumps(manifest, indent=2, allow_nan=False))
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--features", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path("models/carry"))
    parser.add_argument("--version", required=True)
    parser.add_argument("--feature-set", choices=["pose", "pose_ball"], default="pose")
    args = parser.parse_args()
    rows = [json.loads(line) for line in args.features.read_text().splitlines() if line.strip()]
    manifest = train(rows, args.output, args.version, args.feature_set)
    print(
        json.dumps(
            {
                "version": manifest["version"],
                "evaluation": manifest["evaluation"],
                "approvedForInference": False,
            }
        )
    )


if __name__ == "__main__":
    main()
