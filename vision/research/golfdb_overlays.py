"""Render example GolfDB clips with skeletons, annotated events, and held-out predictions."""

import json

import numpy as np

from .common import EXPERIMENTS, GOLFDB_VIDEOS
from .golfdb_events import load_annotations, load_pose
from .overlay import render


def main():
    output = EXPERIMENTS / "overlays"
    output.mkdir(parents=True, exist_ok=True)
    predictions = json.loads((EXPERIMENTS / "swing_phase" / "split1_predictions.json").read_text())
    annotations = load_annotations().set_index("id")
    errors = {r["id"]: float(np.mean(np.abs(np.subtract(r["predicted"], r["events"])))) for r in predictions}
    chosen = {}
    for view in ["face-on", "down-the-line"]:
        ids = [i for i in errors if annotations.loc[i, "view"] == view]
        # The median-error clip is representative; the best clip alone would overstate quality.
        ordered = sorted(ids, key=errors.get)
        chosen[f"{view}_typical"] = ordered[len(ordered) // 2]
    chosen["worst_overall"] = max(errors, key=errors.get)
    by_id = {r["id"]: r for r in predictions}
    for name, clip_id in chosen.items():
        landmarks, _ = load_pose(clip_id)
        record = by_id[clip_id]
        render(
            GOLFDB_VIDEOS / f"{clip_id}.mp4",
            landmarks,
            output / f"golfdb_{clip_id}_{name}.mp4",
            record["predicted"],
            annotated=record["events"],
            upscale=3,
        )
        print(f"{name}: clip {clip_id}, mean abs frame error {errors[clip_id]:.1f}")


if __name__ == "__main__":
    main()
