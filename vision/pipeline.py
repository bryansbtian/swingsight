import math
import os
from pathlib import Path
import subprocess

import cv2
import numpy as np

from .ball import BallTracker
from .features import extract_pose
from .predict import predict

CONNECTIONS = [
    (11, 12),
    (11, 13),
    (13, 15),
    (12, 14),
    (14, 16),
    (11, 23),
    (12, 24),
    (23, 24),
    (23, 25),
    (25, 27),
    (24, 26),
    (26, 28),
]


class FootageError(Exception):
    pass


def analyze(source, destination, roi, club, progress=lambda stage: None, model_dir=None):
    import mediapipe as mp
    from mediapipe.tasks import python
    from mediapipe.tasks.python import vision

    model_path = os.environ.get("POSE_MODEL_PATH", "./models/pose_landmarker_lite.task")
    if not Path(model_path).is_file():
        raise RuntimeError("POSE_MODEL_MISSING")
    capture = cv2.VideoCapture(str(source))
    writer = None
    temporary = Path(str(destination) + ".working.avi")
    try:
        fps = capture.get(cv2.CAP_PROP_FPS)
        count = capture.get(cv2.CAP_PROP_FRAME_COUNT)
        original_w, original_h = int(capture.get(3)), int(capture.get(4))
        if not capture.isOpened() or not math.isfinite(fps) or not 10 <= fps <= 240 or count <= 0:
            raise FootageError(
                "The video could not be decoded or has an unsupported frame rate (10 to 240 FPS)."
            )
        duration = count / fps
        if not 1 <= duration <= 20 or min(original_w, original_h) < 240 or max(original_w, original_h) > 4096:
            raise FootageError("Use a 1 to 20 second video between 240 pixels and 4K resolution.")
        ratio = min(1.0, 1280 / max(original_w, original_h))
        width, height = int(original_w * ratio) // 2 * 2, int(original_h * ratio) // 2 * 2
        sample_stride = max(1, math.ceil(fps / 60))
        output_fps = fps / sample_stride
        writer = cv2.VideoWriter(str(temporary), cv2.VideoWriter_fourcc(*"MJPG"), output_fps, (width, height))
        if not writer.isOpened():
            raise RuntimeError("VIDEO_WRITER_UNAVAILABLE")
        options = vision.PoseLandmarkerOptions(
            base_options=python.BaseOptions(model_asset_path=model_path),
            running_mode=vision.RunningMode.VIDEO,
            num_poses=1,
            min_pose_detection_confidence=0.6,
            min_pose_presence_confidence=0.6,
            min_tracking_confidence=0.6,
        )
        tracker = BallTracker(roi)
        frames = []
        processed, last_progress = 0, -1
        progress("Analyzing Motion")
        with vision.PoseLandmarker.create_from_options(options) as landmarker:
            while True:
                ok, frame = capture.read()
                if not ok:
                    break
                if processed >= 4800:
                    raise FootageError("The decoded video exceeds the processing frame limit.")
                time = processed / fps
                frame = cv2.resize(frame, (width, height))
                tracker.update(frame, time)
                if processed % sample_stride == 0:
                    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    detected = landmarker.detect_for_video(
                        mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)),
                        int(time * 1000),
                    )
                    points = []
                    if detected.pose_landmarks:
                        points = [
                            {
                                "x": float(np.clip(p.x, 0, 1)),
                                "y": float(np.clip(p.y, 0, 1)),
                                "visibility": float(p.visibility),
                            }
                            for p in detected.pose_landmarks[0]
                        ]
                    frames.append({"time": time, "points": points})
                    for a, b in CONNECTIONS:
                        if points and min(points[a]["visibility"], points[b]["visibility"]) >= 0.6:
                            cv2.line(
                                frame,
                                (int(points[a]["x"] * width), int(points[a]["y"] * height)),
                                (int(points[b]["x"] * width), int(points[b]["y"] * height)),
                                (100, 240, 170),
                                2,
                            )
                    if len(tracker.points) >= 4:
                        line = np.array(
                            [(int(p["x"] * width), int(p["y"] * height)) for p in tracker.points],
                            dtype=np.int32,
                        )
                        cv2.polylines(frame, [line], False, (60, 210, 255), 2)
                    writer.write(frame)
                processed += 1
                bucket = int(time // 3)
                if bucket != last_progress:
                    progress("Analyzing Motion")
                    last_progress = bucket
        writer.release()
        writer = None
        if processed < count * 0.9:
            raise FootageError("The video ended unexpectedly. Upload a complete, playable clip.")
        measurements, phases, quality = extract_pose(frames, width / height)
        warnings = [
            "All pose measurements are 2D image-plane proxies. Phase timestamps are heuristic estimates.",
            "The elbow measurement uses the left arm; it is not handedness-aware.",
        ]
        if fps < 60:
            warnings.append("A capture rate of at least 120 FPS is recommended for impact and ball tracking.")
        coverage = quality.get("poseCoverage", 0.0)
        if coverage < 0.7:
            warnings.append(
                "The full body was not visible consistently. Retake with a fixed camera and clear lighting."
            )
        if not phases:
            warnings.append(
                "A complete swing sequence could not be identified. Tempo and phase timing are unavailable."
            )
        result = {
            "schemaVersion": 1,
            "video": {"fps": fps, "duration": processed / fps, "width": original_w, "height": original_h},
            "warnings": warnings,
            "pose": {"coverage": coverage, "frames": frames},
            "phases": phases,
            "measurements": measurements,
            "ball": tracker.result(),
        }
        result["prediction"] = predict(result, club, model_dir)
        progress("Encoding Playback")
        subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-y",
                "-i",
                str(temporary),
                "-an",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "24",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                str(destination),
            ],
            check=True,
            timeout=180,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return result
    finally:
        capture.release()
        if writer:
            writer.release()
        temporary.unlink(missing_ok=True)
