import hashlib
from pathlib import Path
import urllib.request

target = Path("models/pose_landmarker_lite.task")
url = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
target.parent.mkdir(exist_ok=True, parents=True)
if target.exists():
    raise SystemExit("Model already exists. Remove it explicitly before downloading a replacement.")
with urllib.request.urlopen(url, timeout=60) as response:
    content = response.read(20 * 1024 * 1024)
if len(content) < 100000 or len(content) >= 20 * 1024 * 1024:
    raise ValueError("Unexpected model download size")
if hashlib.sha256(content).hexdigest() != "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a":
    raise ValueError("The upstream model differs from the reviewed artifact.")
target.write_bytes(content)
print(f"Downloaded version 1 pose_landmarker_lite.task. SHA256: {hashlib.sha256(content).hexdigest()}")
