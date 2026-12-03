"""Gather every number shown in the presentation from saved experiment outputs.

Slides read only presentation/build/deck-data.json, so no figure is typed by hand. The only
recomputation is the DTL XGBoost out-of-fold predictions for the scatter plot, which uses the
same leave-one-golfer-out code, seed, and features as the reported experiment.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image

from vision.research import caddieset
from vision.research.carry_experiments import evaluate, model_factories
from vision.research.golfdb_events import load_annotations, load_pose

ROOT = Path(__file__).resolve().parents[2]
EXPERIMENTS = ROOT / "output" / "experiments"
OUTPUT = Path(__file__).resolve().parent / "deck-data.json"
ASSETS = Path(__file__).resolve().parents[1] / "assets"

# Pixel regions in capture-app.mjs screenshots (1440x900 viewport at device scale 2).
CROPS = {
    "crop-faceon-top.png": ("faceon-app-playback-top.png", (330, 230, 1150, 1250)),
    "crop-dtl-top.png": ("dtl-app-playback-top.png", (300, 460, 1220, 1925)),
    "crop-dtl-impact.png": ("dtl-app-playback-impact.png", (300, 460, 1220, 1925)),
    "crop-faceon-playback.png": ("faceon-app-analysis.png", (530, 480, 1870, 2260)),
}


def prepare_images():
    for target, (source, box) in CROPS.items():
        Image.open(ASSETS / source).crop(box).save(ASSETS / target)


def records(path):
    frame = pd.read_csv(path).astype(object)
    return frame.where(frame.notna(), None).to_dict(orient="records")


def product_gate():
    """Share of GolfDB clips whose landmarks pass the product's usable-frame rule at 70% coverage.

    vision.features.extract_pose counts a frame only when both shoulders, wrists, and hips have
    visibility of at least 0.6, and inference requires 70% of frames to pass.
    """
    annotations = load_annotations()
    shares = {}
    for view in ["face-on", "down-the-line"]:
        passing = []
        for clip_id in annotations.loc[annotations["view"] == view, "id"]:
            landmarks, _ = load_pose(clip_id)
            visibility = np.nan_to_num(landmarks[:, [11, 12, 15, 16, 23, 24], 2])
            passing.append(np.mean(visibility.min(axis=1) >= 0.6) >= 0.7)
        shares[view] = {"clips": len(passing), "passing": float(np.mean(passing))}
    return shares


def main():
    carry = EXPERIMENTS / "carry"
    phase = EXPERIMENTS / "swing_phase"
    comparison = pd.read_csv(carry / "model_comparison.csv")
    ablation = pd.read_csv(carry / "ablation.csv")
    best_ablation = (
        ablation.loc[ablation.groupby(["View", "Feature Set"])["MAE (Carry Units)"].idxmin()]
        .pivot(index="Feature Set", columns="View", values="MAE (Carry Units)")
        .reset_index()
    )
    split1 = pd.read_csv(phase / "event_detection_split1.csv").set_index("Detector")
    swingnet = pd.read_csv(phase / "swingnet_split1.csv").set_index("Detector")
    players = pd.read_csv(phase / "player_held_out.csv")
    smoothing = pd.read_csv(phase / "smoothing_ablation.csv").set_index("Detector")
    compatibility = json.loads((EXPERIMENTS / "compatibility" / "summary.json").read_text())
    dataset = json.loads((carry / "dataset_report.json").read_text())
    pose_report = json.loads((phase / "dataset_report.json").read_text())

    events = [
        "Address",
        "Toe-Up",
        "Mid-Backswing",
        "Top",
        "Mid-Downswing",
        "Impact",
        "Mid-Follow-Through",
        "Finish",
    ]
    ours = split1.loc["Pose BiGRU Smoothed Ordered (Split 1 Val)"]
    reference = swingnet.loc["SwingNet Published Weights Argmax (Split 1 Val)"]
    heuristic = split1.loc["Product Wrist Heuristic (Split 1 Val)"]

    frame, _ = caddieset.load()
    data = caddieset.view_frame(frame, "DTL")
    matrix = caddieset.design_matrix(data, caddieset.feature_columns(frame, "DTL"), include_club=True)
    target = data["Carry"].to_numpy(dtype=float)
    row, predictions = evaluate(
        "XGBoost", model_factories()["XGBoost"], matrix, target, caddieset.golfer_groups(data)
    )
    woods = data["ClubType"].isin(["W1", "W3"]).to_numpy()

    payload = {
        "carryComparison": comparison.to_dict(orient="records"),
        "ablationBest": best_ablation.to_dict(orient="records"),
        "leakage": records(carry / "leakage_check.csv"),
        "events": events,
        "eventPce": {
            "ours": [float(ours[f"{name} PCE"]) for name in events],
            "swingnet": [float(reference[f"{name} PCE"]) for name in events],
        },
        "eventSummary": {
            "oursPce": float(ours["PCE"]),
            "oursMeanFrameError": float(ours["Mean Abs Frame Error"]),
            "swingnetPce": float(reference["PCE"]),
            "swingnetMeanFrameError": float(reference["Mean Abs Frame Error"]),
            "heuristicPce": float(heuristic["PCE"]),
            "heuristicDetectionRate": float(heuristic["Detection Rate"]),
            "playerHeldOutMin": float(players["PCE"].min()),
            "playerHeldOutMax": float(players["PCE"].max()),
            "smoothedMean": float(smoothing.loc["Pose BiGRU Smoothed Ordered", "PCE mean"]),
            "smoothedStd": float(smoothing.loc["Pose BiGRU Smoothed Ordered", "PCE std"]),
            "rawMean": float(smoothing.loc["Pose BiGRU Raw Ordered", "PCE mean"]),
            "rawStd": float(smoothing.loc["Pose BiGRU Raw Ordered", "PCE std"]),
            "poseDetectionRate": pose_report["meanPoseDetectionRate"],
        },
        "compatibility": compatibility,
        "productGate": product_gate(),
        "dataset": dataset,
        "scatterDtl": {
            "model": "XGBoost",
            "mae": row["MAE (Carry Units)"],
            "r2": row["R2"],
            "woods": [[float(a), float(p)] for a, p in zip(target[woods], predictions[woods])],
            "irons": [[float(a), float(p)] for a, p in zip(target[~woods], predictions[~woods])],
        },
    }
    reported = comparison[(comparison["View"] == "DTL") & (comparison["Model"] == "XGBoost")][
        "MAE (Carry Units)"
    ]
    if not np.isclose(float(reported.iloc[0]), row["MAE (Carry Units)"]):
        raise ValueError("Recomputed scatter predictions do not reproduce the reported DTL XGBoost MAE.")
    OUTPUT.write_text(json.dumps(payload, indent=2, allow_nan=False))
    prepare_images()
    print(f"Wrote {OUTPUT}")


if __name__ == "__main__":
    main()
