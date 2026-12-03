"""Can CaddieSet features be reproduced from MediaPipe on real swing video?

No public video carries both MediaPipe-extractable footage and CaddieSet labels, so feature
agreement cannot be checked shot by shot. This study computes our MediaPipe reimplementation
on GolfDB clips at their human-annotated events and compares the resulting distributions with
CaddieSet's. Agreement here would be necessary but not sufficient for compatibility: GolfDB
golfers are professionals, CaddieSet golfers are amateurs, and pose models differ.
"""

import json

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy.stats import ks_2samp

from . import caddieset
from .caddie_features import event_features, is_left_handed_face_on
from .common import EXPERIMENTS, RESEARCH_MODELS
from .golfdb_events import load_annotations, load_pose
from .reporting import GRID, INK, INK_SUBTLE, SERIES, SURFACE, write_json, write_table

VIEW_MAP = {"FACEON": "face-on", "DTL": "down-the-line"}


def reproduced(view, columns):
    annotations = load_annotations()
    annotations = annotations[annotations["view"] == VIEW_MAP[view]]
    rows = []
    for row in annotations.itertuples():
        landmarks, _ = load_pose(row.id)
        events = row.clipEvents
        left_handed = False
        if view == "FACEON":
            top = int(min(events[3], len(landmarks) - 1))
            if not np.isnan(landmarks[top, 0, 0]):
                left_handed = is_left_handed_face_on(landmarks, top)
        values = event_features(landmarks, events, columns, 1.0, left_handed)
        rows.append({"id": row.id, "leftHanded": left_handed, **values})
    return pd.DataFrame(rows)


def compare(view, frame):
    columns = caddieset.select(caddieset.feature_columns(frame, view), "reproducible")
    caddie = caddieset.view_frame(frame, view)
    golfdb = reproduced(view, columns)
    rows = []
    for column in columns:
        reference = caddie[column].dropna().to_numpy()
        ours = golfdb[column].dropna().to_numpy()
        q1, q3 = np.percentile(reference, [25, 75])
        iqr = max(q3 - q1, 1e-6)
        shift = float(np.median(ours) - np.median(reference))
        ks = ks_2samp(reference, ours)
        rows.append(
            {
                "View": view,
                "Feature": column,
                "CaddieSet N": len(reference),
                "CaddieSet Median": float(np.median(reference)),
                "CaddieSet IQR": float(iqr),
                "GolfDB MediaPipe N": len(ours),
                "GolfDB MediaPipe Median": float(np.median(ours)),
                "GolfDB MediaPipe IQR": float(np.subtract(*np.percentile(ours, [75, 25]))),
                "Median Shift / CaddieSet IQR": shift / iqr,
                "KS Statistic": float(ks.statistic),
                # CaddieSet angles repeat a few exact values (likely integer heatmap coordinates);
                # MediaPipe angles are continuous, so the two inputs differ even with equal medians.
                "CaddieSet Distinct Values": int(len(np.unique(reference))),
                "GolfDB MediaPipe Distinct Values": int(len(np.unique(np.round(ours, 2)))),
                # A loose screen: medians within half an IQR and a modest KS distance.
                "Distribution Match": bool(abs(shift / iqr) <= 0.5 and ks.statistic <= 0.3),
            }
        )
    return pd.DataFrame(rows), golfdb, caddie, columns


def support(view, golfdb):
    """Share of GolfDB clips whose reproduced features all fall inside the model's training range."""
    directory = RESEARCH_MODELS / f"caddieset-carry-{view.lower()}-reproducible"
    manifest = json.loads((directory / "manifest.json").read_text())
    inside = np.ones(len(golfdb), dtype=bool)
    for column, (low, high) in manifest["featureRanges"].items():
        values = golfdb[column].to_numpy()
        inside &= np.isfinite(values) & (values >= low) & (values <= high)
    return float(inside.mean())


def plot(view, columns, golfdb, caddie, output):
    shown = columns[:6]
    fig, axes = plt.subplots(2, 3, figsize=(10, 6), dpi=150)
    fig.patch.set_facecolor(SURFACE)
    for axis, column in zip(axes.ravel(), shown):
        bins = np.linspace(0, 180, 37)
        axis.set_facecolor(SURFACE)
        axis.hist(
            caddie[column].dropna(),
            bins=bins,
            density=True,
            alpha=0.7,
            color=SERIES[0],
            label="CaddieSet (HRNet)",
        )
        axis.hist(
            golfdb[column].dropna(),
            bins=bins,
            density=True,
            alpha=0.7,
            color=SERIES[1],
            label="GolfDB (MediaPipe)",
        )
        axis.set_title(column, color=INK, fontsize=9, loc="left")
        axis.tick_params(colors=INK_SUBTLE, labelsize=7)
        for side in ["top", "right"]:
            axis.spines[side].set_visible(False)
        for side in ["left", "bottom"]:
            axis.spines[side].set_color(GRID)
    for axis in axes.ravel()[len(shown) :]:
        axis.set_visible(False)
    axes.ravel()[0].legend(frameon=False, fontsize=7)
    fig.suptitle(
        f"Joint-Angle Distributions At Swing Events ({view}, Degrees)",
        color=INK,
        fontsize=11,
        x=0.01,
        ha="left",
    )
    fig.tight_layout()
    fig.savefig(output / f"feature_distributions_{view.lower()}.png", facecolor=SURFACE)
    plt.close(fig)


def main():
    output = EXPERIMENTS / "compatibility"
    output.mkdir(parents=True, exist_ok=True)
    frame, _ = caddieset.load()
    tables, summary = [], {}
    for view in ["FACEON", "DTL"]:
        table, golfdb, caddie, columns = compare(view, frame)
        tables.append(table)
        plot(view, columns, golfdb, caddie, output)
        summary[view] = {
            "golfdbClips": len(golfdb),
            "leftHandedDetected": int(golfdb["leftHanded"].sum()),
            "featuresCompared": len(columns),
            "featuresPassingLooseScreen": int(table["Distribution Match"].sum()),
            "clipsInsideTrainingSupport": support(view, golfdb),
        }
    write_table(
        pd.concat(tables),
        output,
        "feature_compatibility",
        "MediaPipe Versus CaddieSet Feature Distributions",
        "Our MediaPipe angles are measured on GolfDB clips at annotated events (CaddieSet event i is "
        "assumed to equal GolfDB event i). Distribution Match is a loose screen (median shift within half "
        "a CaddieSet IQR and KS at most 0.3). Population differences (professionals versus amateurs) and "
        "different pose models both contribute to any mismatch, and agreement would not prove per-shot "
        "equivalence. CaddieSet angles are strongly quantized (few distinct values, many exactly 180), "
        "unlike continuous MediaPipe angles.",
    )
    summary["verdict"] = (
        "Not demonstrated. No dataset pairs smartphone video with CaddieSet labels, CaddieSet's equations are "
        "unpublished, its joints come from a different pose model, its angles are quantized while MediaPipe's are "
        "continuous, and several reproduced angles fail even a loose distribution screen. Product carry "
        "prediction stays disabled."
    )
    write_json(summary, output / "summary.json")
    print(pd.concat(tables).round(2).to_string(index=False))
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
