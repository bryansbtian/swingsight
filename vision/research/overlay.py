"""Skeleton overlay videos with swing-event markers, encoded as browser-playable H.264."""

import subprocess
from pathlib import Path

import cv2
import numpy as np

from vision.pipeline import CONNECTIONS

from .common import GOLFDB_EVENTS


def draw(frame, points, aspect_width, aspect_height):
    if np.isnan(points[0, 0]):
        return
    for a, b in CONNECTIONS:
        if min(points[a, 2], points[b, 2]) >= 0.5:
            cv2.line(
                frame,
                (int(points[a, 0] * aspect_width), int(points[a, 1] * aspect_height)),
                (int(points[b, 0] * aspect_width), int(points[b, 1] * aspect_height)),
                (100, 240, 170),
                2,
                cv2.LINE_AA,
            )
    for index in {joint for pair in CONNECTIONS for joint in pair}:
        if points[index, 2] >= 0.5:
            center = (int(points[index, 0] * aspect_width), int(points[index, 1] * aspect_height))
            cv2.circle(frame, center, 3, (255, 255, 255), -1, cv2.LINE_AA)


def label(frame, text, row, color):
    scale = max(0.4, frame.shape[1] / 900)
    position = (8, int((row + 1) * 22 * scale + 4))
    cv2.putText(frame, text, position, cv2.FONT_HERSHEY_SIMPLEX, scale, (0, 0, 0), 3, cv2.LINE_AA)
    cv2.putText(frame, text, position, cv2.FONT_HERSHEY_SIMPLEX, scale, color, 1, cv2.LINE_AA)


def current_event(frame_index, events):
    """Name of the most recent event at or before this frame, so the label persists between events."""
    name = ""
    for index, frame in enumerate(events):
        if frame_index >= frame:
            name = GOLFDB_EVENTS[index]
    return name


def render(video, landmarks, destination, predicted, annotated=None, upscale=1, hold=6):
    """Write an overlay video. Event frames are repeated `hold` times so they are visible at speed."""
    capture = cv2.VideoCapture(str(video))
    fps = capture.get(cv2.CAP_PROP_FPS)
    width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)) * upscale
    height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT)) * upscale
    scale = min(1.0, 1280 / max(width, height))
    width, height = int(width * scale) // 2 * 2, int(height * scale) // 2 * 2
    destination = Path(destination)
    temporary = destination.with_suffix(".working.avi")
    writer = cv2.VideoWriter(str(temporary), cv2.VideoWriter_fourcc(*"MJPG"), fps, (width, height))
    predicted = [int(value) for value in predicted]
    index = 0
    while True:
        ok, frame = capture.read()
        if not ok or index >= len(landmarks):
            break
        frame = cv2.resize(frame, (width, height), interpolation=cv2.INTER_CUBIC)
        draw(frame, landmarks[index], width, height)
        label(frame, f"Predicted: {current_event(index, predicted)}", 0, (60, 210, 255))
        if annotated is not None:
            label(frame, f"Annotated: {current_event(index, annotated)}", 1, (255, 255, 255))
        repeats = 1
        if index in predicted:
            repeats = hold
        for _ in range(repeats):
            writer.write(frame)
        index += 1
    writer.release()
    capture.release()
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
            "-pix_fmt",
            "yuv420p",
            "-crf",
            "23",
            "-movflags",
            "+faststart",
            str(destination),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    temporary.unlink(missing_ok=True)
    return destination
