"""Image-plane tracker. The normalized ROI is selected by the golfer before upload."""

from dataclasses import dataclass, field
import math

import cv2
import numpy as np


@dataclass
class BallTracker:
    roi: dict | None
    previous: np.ndarray | None = None
    last: tuple | None = None
    velocity: tuple | None = None
    points: list = field(default_factory=list)
    misses: int = 0
    initialized: bool = False
    dimensions: tuple = (1, 1)

    def update(self, frame: np.ndarray, time: float):
        if not self.roi or self.misses > 8:
            return
        height, width = frame.shape[:2]
        self.dimensions = (width, height)
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        gray = cv2.GaussianBlur(gray, (5, 5), 0)
        if self.previous is None:
            self.previous = gray
            self._initialize(gray, width, height, time)
            return
        if not self.initialized:
            return
        delta_time = max(time - self.points[-1]["time"], 1 / 1000)
        center_x, center_y = self.last
        radius = self.roi["radius"]
        if self.velocity:
            center_x += self.velocity[0] * delta_time
            center_y += self.velocity[1] * delta_time
            radius = max(radius, min(0.18, math.hypot(*self.velocity) * delta_time * 1.8))
        mask = np.zeros_like(gray)
        cv2.circle(
            mask, (int(center_x * width), int(center_y * height)), max(8, int(radius * width)), 255, -1
        )
        diff = cv2.absdiff(gray, self.previous)
        _, diff = cv2.threshold(diff, 24, 255, cv2.THRESH_BINARY)
        diff = cv2.bitwise_and(diff, mask)
        # Differencing includes the old ball's dark ghost; retain only currently bright pixels.
        diff = cv2.bitwise_and(diff, cv2.inRange(gray, 160, 255))
        contours, _ = cv2.findContours(diff, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        candidates = []
        for contour in contours:
            area = cv2.contourArea(contour)
            if area < 2 or area > width * height * 0.001:
                continue
            x, y, w, h = cv2.boundingRect(contour)
            if w > h * 5 or h > w * 5:
                continue
            px, py = (x + w / 2) / width, (y + h / 2) / height
            brightness = float(np.percentile(gray[y : y + h, x : x + w], 80))
            if brightness < 180:
                continue
            distance = math.hypot(px - center_x, py - center_y)
            displacement = math.hypot(px - self.last[0], py - self.last[1])
            if displacement < 0.002 or displacement > 0.25:
                continue
            candidates.append((distance, px, py))
        self.previous = gray
        if not candidates:
            # Stationary frames before impact are expected, but a lost moving ball ends a track.
            if self.velocity:
                self.misses += 1
            return
        candidates.sort()
        if len(candidates) > 1 and candidates[1][0] - candidates[0][0] < 0.008:
            self.misses += 1
            return
        _, px, py = candidates[0]
        velocity = ((px - self.last[0]) / delta_time, (py - self.last[1]) / delta_time)
        if self.velocity:
            dot = sum(a * b for a, b in zip(velocity, self.velocity))
            if dot <= 0:
                self.misses += 1
                return
        self.velocity = velocity
        self.last = (px, py)
        self.points.append({"x": px, "y": py, "time": time})
        self.misses = 0

    def _initialize(self, gray, width, height, time):
        cx, cy = int(self.roi["x"] * width), int(self.roi["y"] * height)
        radius = max(5, int(self.roi["radius"] * width))
        mask = np.zeros_like(gray)
        cv2.circle(mask, (cx, cy), radius, 255, -1)
        bright = cv2.inRange(gray, 180, 255)
        bright = cv2.bitwise_and(bright, mask)
        contours, _ = cv2.findContours(bright, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        candidates = []
        for contour in contours:
            area = cv2.contourArea(contour)
            perimeter = cv2.arcLength(contour, True)
            if area < 3 or area > width * height * 0.0008 or perimeter == 0:
                continue
            circularity = 4 * math.pi * area / (perimeter * perimeter)
            if circularity < 0.55:
                continue
            (x, y), _ = cv2.minEnclosingCircle(contour)
            candidates.append((math.hypot(x - cx, y - cy), x / width, y / height))
        if candidates:
            candidates.sort()
            _, x, y = candidates[0]
            self.last = (x, y)
            self.points.append({"x": x, "y": y, "time": time})
            self.initialized = True

    def result(self):
        status = "insufficient"
        reason = "The selected region did not produce an unambiguous moving-ball track."
        confidence = 0.0
        angle = None
        if self.roi is None:
            status = "not_requested"
            reason = "Select the ball in the first frame to enable tracking."
        elif len(self.points) >= 4:
            status = "tracked"
            # This score describes track continuity, not calibrated detection probability.
            confidence = min(0.85, (len(self.points) - 1) / (len(self.points) + self.misses + 3))
            origin, end = self.points[0], self.points[min(3, len(self.points) - 1)]
            width, height = self.dimensions
            angle = math.degrees(
                math.atan2((origin["y"] - end["y"]) * height, (end["x"] - origin["x"]) * width)
            )
            reason = "Candidate track in image coordinates; this is not a 3D launch angle or ball speed."
        return {
            "status": status,
            "reason": reason,
            "confidence": confidence,
            "points": self.points,
            "imagePlaneAngleDegrees": angle,
        }
