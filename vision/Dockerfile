FROM python:3.13-slim-bookworm
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libglib2.0-0 libgl1 libgomp1 libportaudio2 && rm -rf /var/lib/apt/lists/*
COPY vision/requirements.txt /app/vision/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && pip install --no-cache-dir -r vision/requirements.txt
COPY vision /app/vision
COPY scripts/download-pose-model.py /app/scripts/download-pose-model.py
RUN python scripts/download-pose-model.py && useradd --uid 1000 --create-home worker && mkdir /storage && chown worker:worker /storage
ENV POSE_MODEL_PATH=/app/models/pose_landmarker_lite.task
USER worker
CMD ["python", "-m", "vision.worker"]
