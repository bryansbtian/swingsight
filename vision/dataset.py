"""Explicit, offline training ingestion. Never reads the application's database or storage."""

import argparse
import csv
import json
from pathlib import Path
import tempfile

from .features import CLUBS, FEATURE_VERSION, model_features
from .pipeline import analyze


def validated_row(row, root):
    if row.get("consent") != "true" or not row.get("label_source", "").strip():
        raise ValueError(
            "Each row requires explicit consent=true and the actual launch monitor label_source."
        )
    session = row.get("session_id", "").strip()
    if not session or row.get("club") not in CLUBS:
        raise ValueError("A session_id and supported club are required.")
    carry = float(row["carry_yards"])
    if not 1 <= carry <= 450:
        raise ValueError("Carry must be an actual measured distance between 1 and 450 yards.")
    video = (root / row["video_path"]).resolve()
    if not video.is_relative_to(root) or not video.is_file():
        raise ValueError("Training videos must be inside the dedicated dataset directory.")
    roi = None
    if row.get("roi_x") and row.get("roi_y"):
        roi = {"x": float(row["roi_x"]), "y": float(row["roi_y"]), "radius": 0.04}
        if not 0 <= roi["x"] <= 1 or not 0 <= roi["y"] <= 1:
            raise ValueError("ROI coordinates must be normalized.")
    return video, session, carry, roi


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--labels", type=Path, required=True)
    parser.add_argument("--dataset-root", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    root = args.dataset_root.resolve()
    with args.labels.open(newline="") as source:
        rows = list(csv.DictReader(source))
    validated = [(row, validated_row(row, root)) for row in rows]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x") as output, tempfile.TemporaryDirectory() as temp:
        for index, (row, (video, session, carry, roi)) in enumerate(validated):
            result = analyze(video, Path(temp) / f"{index}.mp4", roi, row["club"])
            output.write(
                json.dumps(
                    {
                        "featureVersion": FEATURE_VERSION,
                        "session_id": session,
                        "carry_yards": carry,
                        "club": row["club"],
                        "label_source": row["label_source"],
                        "consent": True,
                        "features": model_features(result, row["club"]),
                    },
                    allow_nan=False,
                )
                + "\n"
            )


if __name__ == "__main__":
    main()
