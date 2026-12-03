"""CaddieSet loading, cleaning, unit checks, and feature grouping.

CaddieSet (Jung et al., CVPRW 2025, MIT-licensed repository) publishes per-event swing features
that the authors computed from Faster R-CNN + HRNet (COCO-17) joints on swing events found by a
fine-tuned SwingNet. Only those derived features are released: no videos, joints, or feature
equations. That fact drives every compatibility decision in this package.
"""

import re

import numpy as np
import pandas as pd

from .common import CADDIESET_CSV

# Ball-flight outcomes come from the launch monitor and are never available to a camera-only
# predictor, so they must never leak into the feature matrix.
OUTCOME_COLUMNS = [
    "Distance",
    "Carry",
    "LrDistanceOut",
    "DirectionAngle",
    "SpinBack",
    "SpinSide",
    "SpinAxis",
    "BallSpeed",
]
EVENT_NAMES = ["Address", "Takeaway", "Backswing", "Top", "Downswing", "Impact", "Follow-Through", "Finish"]
CLUB_ORDER = ["W1", "W3", "I4", "I5", "I6", "I7", "I8", "I9"]
FEATURE_PATTERN = re.compile(r"^(\d)-([A-Z-]+)$")

UPPER_BODY = {
    "SHOULDER-ANGLE",
    "HEAD-LOC",
    "SHOULDER-LOC",
    "LEFT-ARM-ANGLE",
    "RIGHT-ARM-ANGLE",
    "RIGHT-ARMPIT-ANGLE",
    "SHOULDER-HANGING-BACK",
    "SPINE-ANGLE",
    "RIGHT-DISTANCE",
}
LOWER_BODY = {
    "HIP-ROTATION",
    "HIP-SHIFTED",
    "HIP-LINE",
    "HIP-ANGLE",
    "HIP-HANGING-BACK",
    "RIGHT-LEG-ANGLE",
    "LEFT-LEG-ANGLE",
    "LOWER-ANGLE",
    "WEIGHT-SHIFT",
    "FINISH-ANGLE",
}
# These ratios combine upper- and lower-body joints, so they belong only to the full set.
WHOLE_BODY = {"UPPER-TILT", "STANCE-RATIO"}
# Three-joint angles whose published definition is unambiguous up to the pose model itself,
# so MediaPipe can attempt to reproduce them. Ratios, "relative to Address" movements, and
# rotation estimates have unpublished normalizations and sign conventions.
REPRODUCIBLE = {
    "LEFT-ARM-ANGLE",
    "RIGHT-ARM-ANGLE",
    "RIGHT-LEG-ANGLE",
    "LEFT-LEG-ANGLE",
    "LOWER-ANGLE",
    "RIGHT-ARMPIT-ANGLE",
}


def load(path=CADDIESET_CSV):
    """Return (dataframe, cleaning report). Spreadsheet error strings become missing values."""
    raw = pd.read_csv(path)
    report = {"rows": len(raw), "coercedSpreadsheetErrors": {}}
    frame = raw.copy()
    for column in feature_columns(frame):
        numeric = pd.to_numeric(frame[column], errors="coerce")
        coerced = int((numeric.isna() & frame[column].notna()).sum())
        if coerced:
            report["coercedSpreadsheetErrors"][column] = coerced
        # Infinite ratios come from a zero denominator (for example zero stride length), which is
        # a failed measurement rather than an extreme swing, so it is treated as missing.
        infinite = np.isinf(numeric)
        if infinite.any():
            report.setdefault("infiniteValuesSetMissing", {})[column] = int(infinite.sum())
        frame[column] = numeric.mask(infinite)
    duplicated = frame.duplicated()
    report["exactDuplicateRowsDropped"] = int(duplicated.sum())
    frame = frame[~duplicated].reset_index(drop=True)
    report["rowsAfterCleaning"] = len(frame)
    return frame, report


def feature_columns(frame, view=None, max_missing=0.5):
    """Swing-feature columns, optionally restricted to those populated for one camera view."""
    columns = [column for column in frame.columns if FEATURE_PATTERN.match(column)]
    if view is None:
        return columns
    subset = frame[frame["View"] == view]
    return [column for column in columns if subset[column].isna().mean() <= max_missing]


def metric_name(column):
    return FEATURE_PATTERN.match(column).group(2)


def select(columns, group):
    if group == "all":
        return list(columns)
    sets = {"upper": UPPER_BODY, "lower": LOWER_BODY, "reproducible": REPRODUCIBLE}
    return [column for column in columns if metric_name(column) in sets[group]]


def view_overlap(frame):
    """Count DTL rows whose full ball-outcome tuple matches a FACEON row (same physical shot)."""
    keys = ["GolferId", "ClubType", *OUTCOME_COLUMNS]
    faceon = frame[frame["View"] == "FACEON"][keys].drop_duplicates()
    dtl = frame[frame["View"] == "DTL"][keys]
    return int(len(dtl.merge(faceon, on=keys))), int(len(dtl)), int((frame["View"] == "FACEON").sum())


def unit_check(frame):
    """Physical plausibility check for undocumented units.

    The paper and repository state no units. Carry per mph of ball speed is tabulated under each
    interpretation. It rules out BallSpeed in mph but cannot distinguish carry in yards from
    meters, so carry units stay unverified and results are reported in dataset units.
    """
    mph_per_ms = 2.23694
    yards_per_meter = 1.09361
    rows = []
    for club, group in frame.groupby("ClubType"):
        speed_mph = group["BallSpeed"] * mph_per_ms
        rows.append(
            {
                "club": club,
                "shots": len(group),
                "medianCarry": float(group["Carry"].median()),
                "medianBallSpeed": float(group["BallSpeed"].median()),
                "carryYardsPerMphIfYardsAndMs": float((group["Carry"] / speed_mph).median()),
                "carryYardsPerMphIfMetersAndMs": float(
                    (group["Carry"] * yards_per_meter / speed_mph).median()
                ),
                "carryYardsPerMphIfYardsAndMph": float((group["Carry"] / group["BallSpeed"]).median()),
            }
        )
    return pd.DataFrame(rows)


def view_frame(frame, view):
    subset = frame[frame["View"] == view].reset_index(drop=True)
    if subset["Carry"].isna().any() or (subset["Carry"] <= 0).any():
        raise ValueError("CaddieSet carry labels must be present and positive.")
    return subset


def club_one_hot(frame):
    return pd.DataFrame(
        {f"club_{club}": (frame["ClubType"] == club).astype(float) for club in CLUB_ORDER}, index=frame.index
    )


def design_matrix(frame, columns, include_club):
    parts = [frame[columns].astype(float)]
    if include_club:
        parts.append(club_one_hot(frame))
    matrix = pd.concat(parts, axis=1)
    if matrix.shape[1] == 0:
        raise ValueError("Empty feature set.")
    return matrix


def golfer_groups(frame):
    return frame["GolferId"].to_numpy()


def describe_missing(frame, columns):
    return float(np.mean(frame[columns].isna().to_numpy()))
