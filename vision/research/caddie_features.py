"""MediaPipe reimplementation of the CaddieSet features whose definitions are unambiguous.

CaddieSet describes LEFT-ARM-ANGLE as the "angle formed by left shoulder, elbow, and wrist" and
similar three-joint angles, but publishes no code. These functions are our reading of those
descriptions. They are not verified against the authors' HRNet pipeline.
"""

import numpy as np

# MediaPipe Pose indices; "left" and "right" are the person's own sides, as in COCO.
ANGLES = {
    "LEFT-ARM-ANGLE": (11, 13, 15),
    "RIGHT-ARM-ANGLE": (12, 14, 16),
    "RIGHT-LEG-ANGLE": (24, 26, 28),
    "LEFT-LEG-ANGLE": (23, 25, 27),
    "LOWER-ANGLE": (24, 26, 28),
    "RIGHT-ARMPIT-ANGLE": (14, 12, 24),
}
SWAP = {11: 12, 12: 11, 13: 14, 14: 13, 15: 16, 16: 15, 23: 24, 24: 23, 25: 26, 26: 25, 27: 28, 28: 27}


def joint_angle(points, a, b, c, aspect_ratio=1.0):
    """Interior angle at joint b in degrees, after correcting x for non-square frames."""
    scale = np.array([aspect_ratio, 1.0])
    first = (points[a, :2] - points[b, :2]) * scale
    second = (points[c, :2] - points[b, :2]) * scale
    denominator = np.linalg.norm(first) * np.linalg.norm(second)
    if not np.isfinite(denominator) or denominator < 1e-8:
        return np.nan
    return float(np.degrees(np.arccos(np.clip(np.dot(first, second) / denominator, -1.0, 1.0))))


def swap_sides(points):
    order = [SWAP.get(index, index) for index in range(points.shape[0])]
    return points[order]


def is_left_handed_face_on(landmarks, top_frame):
    """Face-on: a right-handed golfer's hands sit on image-left of the hips at the top.

    The camera faces the golfer, so the golfer's trail (right) side appears on image left.
    Swapping sides for left-handed golfers keeps "RIGHT-ARM" meaning the trail arm, which is
    what CaddieSet's right-handed definitions imply.
    """
    points = landmarks[top_frame]
    hands = points[[15, 16], 0].mean()
    hips = points[[23, 24], 0].mean()
    return bool(hands > hips)


def event_features(landmarks, event_frames, metrics, aspect_ratio=1.0, left_handed=False):
    """Return {"<event>-<METRIC>": degrees} for the requested CaddieSet column names."""
    values = {}
    for column in metrics:
        event, name = column.split("-", 1)
        frame = int(event_frames[int(event)])
        points = landmarks[min(max(frame, 0), len(landmarks) - 1)]
        if left_handed:
            points = swap_sides(points)
        if np.isnan(points[0, 0]) or name not in ANGLES:
            values[column] = np.nan
            continue
        values[column] = joint_angle(points, *ANGLES[name], aspect_ratio)
    return values
