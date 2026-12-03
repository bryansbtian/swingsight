"""Run the full research workflow on one swing video and report what each stage produced.

Stages: MediaPipe landmarks, learned swing events, CaddieSet-style joint angles, research carry
model, skeleton overlay. The carry output is a diagnostic, never a product estimate: the
CaddieSet feature compatibility check has not been passed (see compatibility.py), so the
result status is always "disabled_incompatible_features".
"""

import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from .caddie_features import event_features, is_left_handed_face_on
from .common import EXPERIMENTS, GOLFDB_EVENTS, RESEARCH_MODELS, extract_landmarks
from .golfdb_events import decode_ordered, heuristic_events, load_event_model, predict_probabilities
from .overlay import render
from .reporting import write_json

CLUB_CODES = {
    "driver": "W1",
    "3-wood": "W3",
    "4-iron": "I4",
    "5-iron": "I5",
    "6-iron": "I6",
    "7-iron": "I7",
    "8-iron": "I8",
    "9-iron": "I9",
}


def detect_events(landmarks, fps):
    # GolfDB clips are about 30 FPS, so high-frame-rate phone footage is subsampled to match.
    stride = max(1, int(round(fps / 30)))
    model, _ = load_event_model()
    probabilities = predict_probabilities(model, landmarks[::stride], True)
    return decode_ordered(probabilities) * stride, stride


def carry_diagnostic(landmarks, events, club, aspect_ratio, view):
    directory = RESEARCH_MODELS / f"caddieset-carry-{view.lower()}-reproducible"
    manifest = json.loads((directory / "manifest.json").read_text())
    code = CLUB_CODES.get(club)
    if code is None or code not in manifest["clubs"]:
        return {"status": "disabled_incompatible_features", "reason": f"Club {club} is not in CaddieSet."}
    pose_columns = [name for name in manifest["features"] if not name.startswith("club_")]
    left_handed = False
    if view == "FACEON":
        left_handed = is_left_handed_face_on(landmarks, int(events[3]))
    values = event_features(landmarks, events, pose_columns, aspect_ratio, left_handed)
    for name in manifest["features"]:
        if name.startswith("club_"):
            values[name] = float(name == f"club_{code}")
    outside = [
        name
        for name, (low, high) in manifest["featureRanges"].items()
        if not np.isfinite(values[name]) or not low <= values[name] <= high
    ]
    model = joblib.load(directory / "model.joblib")
    row = pd.DataFrame([[values[name] for name in manifest["features"]]], columns=manifest["features"])
    output = float(model.predict(row)[0])
    return {
        "status": "disabled_incompatible_features",
        "reason": manifest["compatibility"],
        "researchModel": directory.name,
        "estimator": manifest["estimator"],
        "leftHandedAssumed": left_handed,
        "features": {name: values[name] for name in pose_columns},
        "featuresOutsideTrainingRange": outside,
        "diagnosticModelOutputNotAnEstimate": output,
        "units": "CaddieSet carry units (undocumented: yards or meters)",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--club", default="driver")
    parser.add_argument("--view", choices=["FACEON", "DTL"], default="FACEON")
    parser.add_argument("--output", type=Path, default=EXPERIMENTS / "inference")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    landmarks, fps, (width, height) = extract_landmarks(args.video, max_side=1280)
    events, stride = detect_events(landmarks, fps)
    heuristic = heuristic_events(landmarks, fps)
    report = {
        "video": args.video.name,
        "fps": fps,
        "frames": len(landmarks),
        "size": [width, height],
        "poseDetectionRate": float(np.mean(~np.isnan(landmarks[:, 0, 0]))),
        "eventModelStride": stride,
        "learnedEvents": {name: int(frame) for name, frame in zip(GOLFDB_EVENTS, events)},
        "productHeuristicEvents": {
            name: int(frame) for name, frame in zip(GOLFDB_EVENTS, heuristic) if np.isfinite(frame)
        },
        "tempoBackswingToDownswing": None,
        "carry": carry_diagnostic(landmarks, events, args.club, width / height, args.view),
    }
    backswing = events[3] - events[0]
    downswing = events[5] - events[3]
    if downswing > 0:
        report["tempoBackswingToDownswing"] = float(backswing / downswing)
    stem = args.video.stem
    render(args.video, landmarks, args.output / f"{stem}_overlay.mp4", events)
    write_json(report, args.output / f"{stem}_report.json")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
