"""Shared paths, seeds, and the MediaPipe landmark adapter used by every research experiment."""

import os
from pathlib import Path

import cv2
import numpy as np

SEED = 442
ROOT = Path(__file__).resolve().parents[2]
EXTERNAL = ROOT / "datasets" / "external"
DERIVED = ROOT / "datasets" / "derived"
GOLFDB_ANNOTATIONS = EXTERNAL / "golfdb" / "data" / "golfDB.pkl"
GOLFDB_VIDEOS = EXTERNAL / "golfdb_videos" / "videos_160"
GOLFDB_POSE = DERIVED / "golfdb_pose"
SWINGNET_WEIGHTS = EXTERNAL / "golfdb_downloads" / "swingnet_1800.pth.tar"
CADDIESET_CSV = EXTERNAL / "caddieset" / "data" / "CaddieSet.csv"
EXPERIMENTS = ROOT / "output" / "experiments"
RESEARCH_MODELS = ROOT / "models" / "research"
POSE_MODEL = Path(os.environ.get("POSE_MODEL_PATH", ROOT / "models" / "pose_landmarker_lite.task"))

GOLFDB_EVENTS = [
    "Address",
    "Toe-Up",
    "Mid-Backswing",
    "Top",
    "Mid-Downswing",
    "Impact",
    "Mid-Follow-Through",
    "Finish",
]


def extract_landmarks(video_path, max_side=None):
    """Return (landmarks[T, 33, 3] as x, y, visibility in normalized image units, fps, size).

    Frames without a detected person are NaN so downstream code cannot mistake them for poses.
    The same Lite model and confidence thresholds as the product worker keep research features
    comparable with what inference would see.
    """
    import mediapipe as mp
    from mediapipe.tasks import python
    from mediapipe.tasks.python import vision

    capture = cv2.VideoCapture(str(video_path))
    fps = capture.get(cv2.CAP_PROP_FPS)
    width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    if not capture.isOpened() or not fps or fps <= 0:
        raise ValueError(f"Cannot decode {video_path}")
    options = vision.PoseLandmarkerOptions(
        base_options=python.BaseOptions(model_asset_path=str(POSE_MODEL)),
        running_mode=vision.RunningMode.VIDEO,
        num_poses=1,
        min_pose_detection_confidence=0.6,
        min_pose_presence_confidence=0.6,
        min_tracking_confidence=0.6,
    )
    frames = []
    index = 0
    with vision.PoseLandmarker.create_from_options(options) as landmarker:
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            if max_side and max(width, height) > max_side:
                ratio = max_side / max(width, height)
                frame = cv2.resize(frame, (int(width * ratio), int(height * ratio)))
            rgb = np.ascontiguousarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            detected = landmarker.detect_for_video(
                mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), int(index * 1000 / fps)
            )
            points = np.full((33, 3), np.nan)
            if detected.pose_landmarks:
                points = np.array([[p.x, p.y, p.visibility] for p in detected.pose_landmarks[0]])
            frames.append(points)
            index += 1
    capture.release()
    landmarks = np.zeros((0, 33, 3))
    if frames:
        landmarks = np.stack(frames)
    return landmarks, float(fps), (width, height)
