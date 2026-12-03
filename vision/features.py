"""Versioned 2D features shared by labeled-data extraction and inference."""

import math
import numpy as np

FEATURE_VERSION = "image-plane-v1"
POSE_FEATURES = [
    "tempo",
    "backswingSeconds",
    "downswingSeconds",
    "shoulderRotationProxy",
    "hipRotationProxy",
    "wristSpeedBodyLengthsPerSecond",
    "leadElbowAngle",
]
BALL_FEATURES = ["ballImageSpeed", "ballImageAngle", "ballTrackConfidence"]
CLUBS = [
    "driver",
    "3-wood",
    "5-wood",
    "hybrid",
    "4-iron",
    "5-iron",
    "6-iron",
    "7-iron",
    "8-iron",
    "9-iron",
    "pitching-wedge",
    "sand-wedge",
    "lob-wedge",
]


def distance(a, b):
    return math.hypot(a["x"] - b["x"], a["y"] - b["y"])


def extract_pose(frames, aspect_ratio=1.0):
    measurements = dict.fromkeys(POSE_FEATURES)
    frames = [
        {**frame, "points": [{**point, "x": point["x"] * aspect_ratio} for point in frame["points"]]}
        for frame in frames
    ]
    usable = [
        f
        for f in frames
        if len(f["points"]) == 33
        and min(f["points"][i]["visibility"] for i in [11, 12, 15, 16, 23, 24]) >= 0.6
    ]
    if len(usable) < 15:
        return measurements, [], {"poseCoverage": len(usable) / max(1, len(frames))}
    times = np.array([f["time"] for f in usable])
    wrists = np.array(
        [
            [
                (f["points"][15]["x"] + f["points"][16]["x"]) / 2,
                (f["points"][15]["y"] + f["points"][16]["y"]) / 2,
            ]
            for f in usable
        ]
    )
    scales = [distance(f["points"][11], f["points"][23]) for f in usable]
    scale = max(float(np.median(scales)), 0.05)
    smoothed = np.stack(
        [
            np.convolve(np.pad(wrists[:, axis], (2, 2), mode="edge"), np.ones(5) / 5, mode="valid")
            for axis in [0, 1]
        ],
        axis=1,
    )
    speeds = np.linalg.norm(np.diff(smoothed, axis=0), axis=1) / np.maximum(np.diff(times), 0.001) / scale
    measurements["wristSpeedBodyLengthsPerSecond"] = float(np.quantile(speeds, 0.95))
    for name, left, right in [("shoulderRotationProxy", 11, 12), ("hipRotationProxy", 23, 24)]:
        widths = [distance(f["points"][left], f["points"][right]) / scale for f in usable]
        measurements[name] = float(np.quantile(widths, 0.95) - np.quantile(widths, 0.05))
    # Follow-through hands can be higher than the backswing, so use the first substantial turning point.
    top = -1
    for index in range(3, len(usable) - 5):
        before = smoothed[index - 1, 1] - smoothed[index, 1]
        after = smoothed[index + 1, 1] - smoothed[index, 1]
        recovery = smoothed[(times > times[index]) & (times <= times[index] + 1.5), 1]
        if (
            before > 0
            and after >= 0
            and len(recovery)
            and np.max(recovery) - smoothed[index, 1] > 0.3 * scale
        ):
            if smoothed[0, 1] - smoothed[index, 1] > 0.3 * scale:
                top = index
                break
    phases = []
    if 3 <= top < len(usable) - 5:
        window_end = int(np.searchsorted(times, times[top] + 1.5))
        low_point = top + int(np.argmax(smoothed[top:window_end, 1]))
        downswing_speeds = speeds[top : max(top + 1, low_point)]
        near_peak = np.flatnonzero(downswing_speeds >= np.max(downswing_speeds) * 0.98)
        impact = top + 1 + int(near_peak[-1])
        onset = np.flatnonzero(speeds[:top] > max(0.5, np.max(speeds[:top]) * 0.2))
        if len(onset) and impact + 1 < len(usable):
            address = max(0, int(onset[0]) - 1)
            backswing = float(times[top] - times[address])
            downswing = float(times[impact] - times[top])
            excursion = float(np.max(smoothed[:, 1]) - np.min(smoothed[:, 1])) / scale
            if 0.25 <= backswing <= 4 and 0.08 <= downswing <= 1.5 and excursion >= 0.4:
                measurements.update(
                    tempo=backswing / downswing, backswingSeconds=backswing, downswingSeconds=downswing
                )
                indices = [address, (address + top) // 2, top, (top + impact) // 2, impact, len(usable) - 1]
                names = ["Address", "Backswing", "Transition", "Downswing", "Impact", "Follow-Through"]
                phases = [{"name": name, "time": float(times[index])} for name, index in zip(names, indices)]
                p = usable[top]["points"]
                a = np.array([p[11]["x"] - p[13]["x"], p[11]["y"] - p[13]["y"]])
                b = np.array([p[15]["x"] - p[13]["x"], p[15]["y"] - p[13]["y"]])
                denominator = np.linalg.norm(a) * np.linalg.norm(b)
                if denominator > 1e-8:
                    measurements["leadElbowAngle"] = float(
                        np.degrees(np.arccos(np.clip(np.dot(a, b) / denominator, -1, 1)))
                    )
    return measurements, phases, {"poseCoverage": len(usable) / max(1, len(frames))}


def model_features(result, club):
    features = dict(result["measurements"])
    points = result["ball"]["points"]
    features.update(ballImageSpeed=None, ballImageAngle=None, ballTrackConfidence=None)
    if result["ball"]["status"] == "tracked" and len(points) >= 4:
        a, b = points[1], points[3]
        features["ballImageSpeed"] = distance(a, b) / max(0.001, b["time"] - a["time"])
        features["ballImageAngle"] = result["ball"]["imagePlaneAngleDegrees"]
        features["ballTrackConfidence"] = result["ball"]["confidence"]
    for name in CLUBS:
        features[f"club_{name}"] = float(club == name)
    return features
