"""GolfDB swing-event detection from MediaPipe landmarks, evaluated against annotated frames.

Three detectors are compared on identical clips:
  1. The product's wrist-motion heuristic (vision.features.extract_pose), unchanged.
  2. A bidirectional GRU over normalized MediaPipe landmark sequences, trained here.
  3. The published SwingNet weights (see golfdb_swingnet.py), as an RGB reference.

The GolfDB metric is PCE: an event is correct when it lands within
max(1, round((impact - address) / 30)) frames of the annotation.
"""

import argparse
import json

import numpy as np
import pandas as pd
import torch
from scipy.signal import savgol_filter
from sklearn.model_selection import GroupKFold
from torch import nn

from vision.features import extract_pose

from .common import (
    EXPERIMENTS,
    GOLFDB_ANNOTATIONS,
    GOLFDB_EVENTS,
    GOLFDB_POSE,
    RESEARCH_MODELS,
    SEED,
)
from .reporting import write_json, write_table

JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
# Mirroring swaps each left joint with its right counterpart so left-handed swings look right-handed.
MIRROR = {11: 12, 12: 11, 13: 14, 14: 13, 15: 16, 16: 15, 23: 24, 24: 23, 25: 26, 26: 25, 27: 28, 28: 27}
BACKGROUND = 8
HEURISTIC_MAP = {
    "Address": 0,
    "Backswing": 2,
    "Transition": 3,
    "Downswing": 4,
    "Impact": 5,
    "Follow-Through": 7,
}


def load_annotations():
    frame = pd.read_pickle(GOLFDB_ANNOTATIONS)
    frame["clipEvents"] = frame["events"].apply(lambda events: np.asarray(events[1:9]) - events[0])
    return frame


def load_pose(clip_id):
    data = np.load(GOLFDB_POSE / f"{clip_id}.npz")
    return data["landmarks"].astype(float), float(data["fps"])


def fill_missing(landmarks):
    """Linearly interpolate frames without a detected person, so the sequence model sees motion."""
    filled = landmarks.copy()
    frames = np.arange(len(filled))
    valid = ~np.isnan(filled[:, 0, 0])
    if not valid.any():
        return np.zeros_like(filled), 0.0
    for joint in range(filled.shape[1]):
        for axis in range(filled.shape[2]):
            filled[:, joint, axis] = np.interp(frames, frames[valid], filled[valid, joint, axis])
    return filled, float(valid.mean())


def smooth(landmarks, window=7):
    if len(landmarks) < window:
        return landmarks
    smoothed = landmarks.copy()
    smoothed[:, :, :2] = savgol_filter(landmarks[:, :, :2], window, 2, axis=0)
    return smoothed


def mirror(landmarks):
    flipped = landmarks.copy()
    flipped[:, :, 0] = 1.0 - flipped[:, :, 0]
    order = [MIRROR.get(index, index) for index in range(flipped.shape[1])]
    return flipped[:, order]


def frame_features(landmarks, smoothing=True):
    """Translation- and scale-normalized joint positions, velocities, and visibility per frame.

    Normalizing by the hip center and median torso length makes the representation independent
    of where the golfer stands in the frame, which matters when moving from GolfDB's cropped
    clips to full smartphone frames.
    """
    filled, _ = fill_missing(landmarks)
    if smoothing:
        filled = smooth(filled)
    hips = filled[:, [23, 24], :2].mean(axis=1)
    shoulders = filled[:, [11, 12], :2].mean(axis=1)
    scale = max(float(np.median(np.linalg.norm(shoulders - hips, axis=1))), 1e-3)
    positions = (filled[:, JOINTS, :2] - hips[:, None, :]) / scale
    velocity = np.diff(positions, axis=0, prepend=positions[:1])
    visibility = filled[:, JOINTS, 2]
    return np.concatenate(
        [positions.reshape(len(filled), -1), velocity.reshape(len(filled), -1), visibility], axis=1
    ).astype(np.float32)


def frame_labels(length, events):
    labels = np.full(length, BACKGROUND, dtype=np.int64)
    for index, frame in enumerate(events):
        if 0 <= frame < length:
            labels[frame] = index
    return labels


class EventGRU(nn.Module):
    def __init__(self, inputs, hidden=128):
        super().__init__()
        self.project = nn.Sequential(nn.Linear(inputs, hidden), nn.ReLU())
        self.gru = nn.GRU(hidden, hidden, num_layers=2, batch_first=True, bidirectional=True, dropout=0.2)
        self.head = nn.Linear(hidden * 2, 9)

    def forward(self, features):
        output, _ = self.gru(self.project(features))
        return self.head(output)


def batches(items, size, rng):
    order = rng.permutation(len(items))
    for start in range(0, len(order), size):
        yield [items[index] for index in order[start : start + size]]


def train_gru(clips, smoothing, epochs=40, seed=SEED, window=160):
    """Train on (landmarks, events) pairs. Mirroring is applied at random to cover both handedness.

    Like SwingNet, training uses random fixed-length windows: padding every batch to the longest
    clip made CPU training roughly four times slower. Evaluation always runs on whole clips.
    """
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    inputs = frame_features(clips[0][0], smoothing).shape[1]
    model = EventGRU(inputs)
    # Events are 8 frames among hundreds, so background is down-weighted as in SwingNet.
    weights = torch.tensor([1 / 8] * 8 + [1 / 35], dtype=torch.float32)
    loss_function = nn.CrossEntropyLoss(weight=weights, ignore_index=-100)
    optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, epochs)
    prepared = [
        (
            frame_features(landmarks, smoothing),
            frame_features(mirror(landmarks), smoothing),
            frame_labels(len(landmarks), events),
        )
        for landmarks, events in clips
    ]
    for _ in range(epochs):
        model.train()
        for batch in batches(prepared, 32, rng):
            sequences, targets = [], []
            for features, mirrored, labels in batch:
                if rng.random() < 0.5:
                    features = mirrored
                start = 0
                if len(features) > window:
                    start = int(rng.integers(0, len(features) - window + 1))
                sequences.append(torch.from_numpy(features[start : start + window]))
                targets.append(torch.from_numpy(labels[start : start + window]))
            padded = nn.utils.rnn.pad_sequence(sequences, batch_first=True)
            labels = nn.utils.rnn.pad_sequence(targets, batch_first=True, padding_value=-100)
            optimizer.zero_grad()
            logits = model(padded)
            loss = loss_function(logits.reshape(-1, 9), labels.reshape(-1))
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
        scheduler.step()
    model.eval()
    return model


def predict_probabilities(model, landmarks, smoothing):
    with torch.no_grad():
        logits = model(torch.from_numpy(frame_features(landmarks, smoothing))[None])[0]
    return torch.softmax(logits, dim=1).numpy()


def decode_argmax(probabilities):
    """SwingNet's decoding: each event independently takes its most probable frame."""
    return np.argmax(probabilities[:, :8], axis=0)


def decode_ordered(probabilities):
    """Most probable non-decreasing event sequence, since swing events always occur in order."""
    log = np.log(np.clip(probabilities[:, :8], 1e-9, 1))
    length = len(log)
    score = log[:, 0].copy()
    back = np.zeros((8, length), dtype=int)
    for event in range(1, 8):
        best_index = np.zeros(length, dtype=int)
        running = 0
        for frame in range(1, length):
            if score[frame] > score[running]:
                running = frame
            best_index[frame] = running
        back[event] = best_index
        score = score[best_index] + log[:, event]
    frames = np.zeros(8, dtype=int)
    frames[7] = int(np.argmax(score))
    for event in range(7, 0, -1):
        frames[event - 1] = back[event][frames[event]]
    return frames


def tolerance(events):
    return int(max(np.round((events[5] - events[0]) / 30), 1))


def score_predictions(records):
    """records: list of dicts with 'events' (8 annotated frames) and 'predicted' (8 frames or NaN)."""
    deltas = np.array([np.abs(np.asarray(r["predicted"], dtype=float) - r["events"]) for r in records])
    tolerances = np.array([tolerance(r["events"]) for r in records])
    correct = deltas <= tolerances[:, None]
    correct[np.isnan(deltas)] = False
    return deltas, correct


def summarize(name, records, events=range(8)):
    deltas, correct = score_predictions(records)
    events = list(events)
    row = {"Detector": name, "Clips": len(records), "PCE": float(correct[:, events].mean())}
    for index in events:
        row[f"{GOLFDB_EVENTS[index]} PCE"] = float(correct[:, index].mean())
    detected = deltas[:, events]
    row["Mean Abs Frame Error"] = float(np.nanmean(detected))
    row["Median Abs Frame Error"] = float(np.nanmedian(detected))
    row["Detection Rate"] = float(np.mean(~np.isnan(deltas[:, events[0]])))
    return row


def heuristic_events(landmarks, fps):
    """Run the product heuristic unchanged on cached landmarks and map its phases to GolfDB events."""
    frames = []
    for index, points in enumerate(landmarks):
        converted = []
        if not np.isnan(points[0, 0]):
            converted = [{"x": float(p[0]), "y": float(p[1]), "visibility": float(p[2])} for p in points]
        frames.append({"time": index / fps, "points": converted})
    _, phases, _ = extract_pose(frames, 1.0)
    predicted = np.full(8, np.nan)
    for phase in phases:
        predicted[HEURISTIC_MAP[phase["name"]]] = round(phase["time"] * fps)
    return predicted


def load_clips(annotations):
    clips = {}
    for row in annotations.itertuples():
        landmarks, fps = load_pose(row.id)
        clips[row.id] = (landmarks, fps, row.clipEvents)
    return clips


def evaluate_gru(model, clips, ids, smoothing):
    argmax_records, ordered_records = [], []
    for clip_id in ids:
        landmarks, _, events = clips[clip_id]
        probabilities = predict_probabilities(model, landmarks, smoothing)
        argmax_records.append({"id": clip_id, "events": events, "predicted": decode_argmax(probabilities)})
        ordered_records.append({"id": clip_id, "events": events, "predicted": decode_ordered(probabilities)})
    return argmax_records, ordered_records


def run(args):
    torch.set_num_threads(args.threads)
    annotations = load_annotations()
    clips = load_clips(annotations)
    output = EXPERIMENTS / "swing_phase"
    coverage = [fill_missing(clips[i][0])[1] for i in annotations["id"]]
    rows, cross_split, per_view = [], [], []

    heuristic_records = []
    for row in annotations.itertuples():
        landmarks, fps, events = clips[row.id]
        heuristic_records.append(
            {"id": row.id, "events": events, "predicted": heuristic_events(landmarks, fps)}
        )
    mapped = sorted(HEURISTIC_MAP.values())
    split_one = set(annotations.loc[annotations["split"] == 1, "id"])
    rows.append(
        summarize(
            "Product Wrist Heuristic (Split 1 Val)",
            [r for r in heuristic_records if r["id"] in split_one],
            mapped,
        )
    )
    rows.append(summarize("Product Wrist Heuristic (All 1400 Clips)", heuristic_records, mapped))

    saved_model = None
    for split in [1, 2, 3, 4]:
        test_ids = annotations.loc[annotations["split"] == split, "id"].tolist()
        train_ids = annotations.loc[annotations["split"] != split, "id"].tolist()
        training = [(clips[i][0], clips[i][2]) for i in train_ids]
        for smoothing in [True, False]:
            model = train_gru(training, smoothing, epochs=args.epochs)
            argmax_records, ordered_records = evaluate_gru(model, clips, test_ids, smoothing)
            label = "Smoothed"
            if not smoothing:
                label = "Raw"
            for decoder, records in [("Argmax", argmax_records), ("Ordered", ordered_records)]:
                summary = summarize(f"Pose BiGRU {label} {decoder}", records)
                cross_split.append({"Split": split, **summary})
                if split == 1:
                    rows.append({**summary, "Detector": f"Pose BiGRU {label} {decoder} (Split 1 Val)"})
            if split == 1 and smoothing:
                saved_model = model
                view_of = dict(zip(annotations["id"], annotations["view"]))
                for view in ["face-on", "down-the-line", "other"]:
                    subset = [r for r in ordered_records if view_of[r["id"]] == view]
                    per_view.append({"View": view, **summarize("Pose BiGRU Smoothed Ordered", subset)})
                write_json(
                    [
                        {
                            "id": int(r["id"]),
                            "events": r["events"].tolist(),
                            "predicted": r["predicted"].tolist(),
                        }
                        for r in ordered_records
                    ],
                    output / "split1_predictions.json",
                )
        print(f"Finished official split {split}", flush=True)

    # Official splits are random over videos, so a player can appear in train and test.
    # Grouping by player measures generalization to unseen golfers.
    players = annotations["player"].to_numpy()
    player_rows = []
    for fold, (train_index, test_index) in enumerate(
        GroupKFold(4).split(annotations, groups=players), start=1
    ):
        train_ids = annotations.iloc[train_index]["id"].tolist()
        test_ids = annotations.iloc[test_index]["id"].tolist()
        model = train_gru([(clips[i][0], clips[i][2]) for i in train_ids], True, epochs=args.epochs)
        _, ordered_records = evaluate_gru(model, clips, test_ids, True)
        player_rows.append(
            {"Fold": fold, **summarize("Pose BiGRU Smoothed Ordered (Player-Held-Out)", ordered_records)}
        )
        print(f"Finished player fold {fold}", flush=True)

    table = pd.DataFrame(cross_split)
    aggregate = (
        table.groupby("Detector")[["PCE", "Mean Abs Frame Error", "Median Abs Frame Error"]]
        .agg(["mean", "std"])
        .reset_index()
    )
    aggregate.columns = [" ".join(part for part in column if part).strip() for column in aggregate.columns]
    players_frame = pd.DataFrame(player_rows)
    write_table(
        pd.DataFrame(rows),
        output,
        "event_detection_split1",
        "Swing Event Detection On GolfDB Split 1",
        "PCE uses GolfDB's tolerance. The product heuristic emits six phases; only events it maps to are "
        "scored (Address, Mid-Backswing, Top, Mid-Downswing, Impact, Finish), and missed swings count as "
        "incorrect. Its mid-phase times are temporal midpoints, not GolfDB's shaft-parallel definitions.",
    )
    write_table(table, output, "event_detection_all_splits", "Pose BiGRU On All Four Official Splits")
    write_table(
        aggregate,
        output,
        "smoothing_ablation",
        "Temporal Smoothing Ablation (Mean And SD Over Four Official Splits)",
        "Paired comparison: identical clips, splits, seed, and architecture; only Savitzky-Golay "
        "smoothing (window 7, order 2) of landmarks differs.",
    )
    write_table(
        players_frame, output, "player_held_out", "Pose BiGRU With Unseen Golfers (GroupKFold By Player)"
    )
    write_table(pd.DataFrame(per_view), output, "per_view_split1", "Split 1 Results By Camera View")
    write_json(
        {
            "clips": len(annotations),
            "meanPoseDetectionRate": float(np.mean(coverage)),
            "clipsWithoutAnyPose": int(np.sum(np.array(coverage) == 0)),
            "epochs": args.epochs,
            "seed": SEED,
        },
        output / "dataset_report.json",
    )
    directory = RESEARCH_MODELS / "golfdb-pose-events"
    directory.mkdir(parents=True, exist_ok=True)
    torch.save(saved_model.state_dict(), directory / "model.pt")
    write_json(
        {
            "kind": "research-only",
            "license": "Trained on GolfDB (CC BY-NC 4.0); non-commercial use only.",
            "trainedOn": "GolfDB official splits 2, 3, 4 (split 1 held out)",
            "inputs": "MediaPipe Pose Lite landmarks, hip-centered, torso-scaled, Savitzky-Golay smoothed",
            "joints": JOINTS,
            "events": GOLFDB_EVENTS,
            "decoder": "ordered",
            "split1": next(r for r in rows if r["Detector"] == "Pose BiGRU Smoothed Ordered (Split 1 Val)"),
        },
        directory / "manifest.json",
    )
    print(
        pd.DataFrame(rows)[["Detector", "PCE", "Mean Abs Frame Error", "Median Abs Frame Error"]]
        .round(3)
        .to_string()
    )
    print(aggregate.round(3).to_string())
    print(players_frame[["Fold", "PCE", "Mean Abs Frame Error"]].round(3).to_string())


def load_event_model():
    directory = RESEARCH_MODELS / "golfdb-pose-events"
    manifest = json.loads((directory / "manifest.json").read_text())
    model = EventGRU(len(JOINTS) * 5)
    model.load_state_dict(torch.load(directory / "model.pt", weights_only=True))
    model.eval()
    return model, manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--epochs", type=int, default=40)
    parser.add_argument("--threads", type=int, default=8)
    run(parser.parse_args())


if __name__ == "__main__":
    main()
