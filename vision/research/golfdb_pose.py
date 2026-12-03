"""Extract MediaPipe landmarks for every GolfDB 160px clip into a gitignored cache."""

import argparse
from multiprocessing import Pool

import numpy as np
import pandas as pd

from .common import GOLFDB_ANNOTATIONS, GOLFDB_POSE, GOLFDB_VIDEOS, extract_landmarks


def extract_one(clip_id):
    target = GOLFDB_POSE / f"{clip_id}.npz"
    if target.exists():
        return clip_id, "cached"
    landmarks, fps, _ = extract_landmarks(GOLFDB_VIDEOS / f"{clip_id}.mp4")
    # Write to a temporary name first so an interrupted run never leaves a truncated cache entry.
    partial = GOLFDB_POSE / f"{clip_id}.partial.npz"
    np.savez_compressed(partial, landmarks=landmarks.astype(np.float32), fps=fps)
    partial.replace(target)
    return clip_id, "extracted"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()
    GOLFDB_POSE.mkdir(parents=True, exist_ok=True)
    ids = pd.read_pickle(GOLFDB_ANNOTATIONS)["id"].tolist()
    with Pool(args.workers) as pool:
        for count, (clip_id, status) in enumerate(pool.imap_unordered(extract_one, ids), start=1):
            if count % 50 == 0:
                print(f"{count}/{len(ids)} clips ({status} {clip_id})", flush=True)
    print(f"Landmarks cached in {GOLFDB_POSE}")


if __name__ == "__main__":
    main()
