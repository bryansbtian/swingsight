import json
from pathlib import Path

import cv2
import numpy as np
import pytest

from vision.ball import BallTracker
from vision.dataset import validated_row
from vision.features import extract_pose, model_features, CLUBS, FEATURE_VERSION, POSE_FEATURES, BALL_FEATURES
from vision.predict import predict
from vision.train import split_sessions, train


def test_missing_ball_roi_and_blank_footage_do_not_create_tracks():
    frame = np.zeros((240, 320, 3), dtype=np.uint8)
    tracker = BallTracker(None)
    tracker.update(frame, 0)
    assert tracker.result()["status"] == "not_requested"
    tracker = BallTracker({"x": 0.5, "y": 0.5, "radius": 0.05})
    for index in range(10):
        tracker.update(frame, index / 60)
    assert tracker.result()["status"] == "insufficient"
    assert tracker.result()["imagePlaneAngleDegrees"] is None


def test_visible_synthetic_ball_tracks_image_plane_motion_only():
    tracker = BallTracker({"x": 0.2, "y": 0.6, "radius": 0.06})
    for index in range(8):
        frame = np.zeros((400, 600, 3), dtype=np.uint8)
        cv2.circle(frame, (120 + index * 12, 240 - index * 6), 5, (255, 255, 255), -1)
        tracker.update(frame, index / 120)
    assert tracker.result()["status"] == "tracked"
    assert 0 < tracker.result()["confidence"] < 1
    assert tracker.result()["imagePlaneAngleDegrees"] is not None


def test_missing_and_stationary_pose_have_no_invented_phase_timings():
    measurements, phases, _ = extract_pose([])
    assert phases == []
    assert all(value is None for value in measurements.values())
    points = [{"x": 0.5, "y": 0.5, "visibility": 1.0} for _ in range(33)]
    measurements, phases, quality = extract_pose([{"time": i / 30, "points": points} for i in range(60)])
    assert phases == []
    assert measurements["tempo"] is None
    assert quality["poseCoverage"] == 1


def test_no_model_means_no_carry_prediction():
    result = predict({}, "7-iron", None)
    assert result["status"] == "model_unavailable"
    assert result["carryYards"] is None
    assert result["interval"] is None


def test_missing_or_corrupt_model_does_not_discard_measurements(tmp_path):
    assert predict({}, "7-iron", tmp_path)["status"] == "model_unavailable"
    (tmp_path / "manifest.json").write_text("not-json")
    assert predict({}, "7-iron", tmp_path)["carryYards"] is None


def test_phase_estimation_does_not_confuse_higher_follow_through_for_backswing():
    frames = []
    for index in range(150):
        time = index / 60
        y = float(np.interp(time, [0, 0.3, 1.2, 1.5, 2.2, 2.5], [0.7, 0.7, 0.25, 0.7, 0.15, 0.15]))
        points = [{"x": 0.5, "y": 0.5, "visibility": 1.0} for _ in range(33)]
        for joint in [11, 12]:
            points[joint]["y"] = 0.4
        for joint in [23, 24]:
            points[joint]["y"] = 0.7
        for joint in [15, 16]:
            points[joint]["y"] = y
        frames.append({"time": time, "points": points})
    measurements, phases, _ = extract_pose(frames, 16 / 9)
    assert len(phases) == 6
    assert 1.1 < phases[2]["time"] < 1.3
    assert measurements["tempo"] > 1
    assert [phase["time"] for phase in phases] == sorted(phase["time"] for phase in phases)


def test_reviewed_synthetic_artifact_inference_and_integrity_checks(tmp_path):
    manifest = train(synthetic_training_rows(), tmp_path, "inference-test-only", "pose")
    directory = tmp_path / manifest["version"]
    manifest["approvedForInference"] = True
    (directory / "manifest.json").write_text(json.dumps(manifest))
    result = {
        "measurements": {name: 1.5 for name in POSE_FEATURES},
        "pose": {"coverage": 1.0},
        "phases": [{"name": "Transition", "time": 1.2}],
        "ball": {"points": [], "status": "not_requested"},
    }
    predicted = predict(result, "7-iron", directory)
    assert predicted["status"] == "available"
    assert predicted["interval"]["lower"] <= predicted["carryYards"] <= predicted["interval"]["upper"]
    assert predict(result, "driver", directory)["status"] == "out_of_distribution"
    result["measurements"]["tempo"] = None
    assert predict(result, "7-iron", directory)["status"] == "insufficient_features"
    (directory / "model.ubj").write_bytes(b"tampered-test-artifact")
    assert predict(result, "7-iron", directory)["status"] == "model_unavailable"


def test_unapproved_model_is_never_loaded(tmp_path):
    (tmp_path / "manifest.json").write_text(
        json.dumps({"version": "test-only", "featureVersion": FEATURE_VERSION, "approvedForInference": False})
    )
    assert predict({}, "7-iron", tmp_path)["status"] == "model_unavailable"


def test_dataset_requires_consent_provenance_and_bounded_paths(tmp_path):
    video = tmp_path / "sample.mp4"
    video.write_bytes(b"not-real-video-test-only")
    row = {
        "video_path": "sample.mp4",
        "session_id": "test-session",
        "carry_yards": "100",
        "club": "7-iron",
        "consent": "true",
        "label_source": "test-fixture-only",
    }
    assert validated_row(row, tmp_path)[0] == video
    for update in [
        {"consent": "false"},
        {"label_source": ""},
        {"video_path": "../escape.mp4"},
        {"carry_yards": "nan"},
        {"club": "invalid"},
        {"roi_x": "2", "roi_y": "0.5"},
    ]:
        with pytest.raises(ValueError):
            validated_row({**row, **update}, tmp_path)


def synthetic_training_rows():
    # These fixtures test mechanics only and must never become a product model or accuracy claim.
    random = np.random.default_rng(42)
    rows = []
    for session in range(20):
        for _ in range(10):
            features = {name: float(random.uniform(1, 2)) for name in POSE_FEATURES + BALL_FEATURES}
            features.update({f"club_{club}": float(club == "7-iron") for club in CLUBS})
            rows.append(
                {
                    "featureVersion": FEATURE_VERSION,
                    "session_id": f"test-only-{session}",
                    "carry_yards": 100 + 20 * features["tempo"],
                    "club": "7-iron",
                    "features": features,
                    "label_source": "synthetic-test-only",
                    "consent": True,
                }
            )
    return rows


def test_training_splits_never_share_recording_sessions():
    rows = synthetic_training_rows()
    train_ids, cal_ids, test_ids = split_sessions(rows)
    groups = [{rows[i]["session_id"] for i in ids} for ids in [train_ids, cal_ids, test_ids]]
    assert not groups[0] & groups[1]
    assert not groups[0] & groups[2]
    assert not groups[1] & groups[2]
    with pytest.raises(ValueError):
        split_sessions(rows[:10])


def test_training_writes_versioned_unapproved_artifacts_and_comparisons(tmp_path):
    rows = synthetic_training_rows()
    manifest = train(rows, tmp_path, "synthetic-unit-test-only", "pose")
    assert manifest["approvedForInference"] is False
    assert (tmp_path / manifest["version"] / "model.ubj").is_file()
    assert all(key in manifest["evaluation"] for key in ["averageBaseline", "pose", "pose_ball"])
    assert manifest["evaluation"]["pose"]["shots"] > 0
    assert predict({}, "7-iron", tmp_path / manifest["version"])["carryYards"] is None
    with pytest.raises(FileExistsError):
        train(rows, tmp_path, manifest["version"], "pose")


def test_model_features_keep_ball_features_missing_when_tracking_failed():
    result = {"measurements": dict.fromkeys(POSE_FEATURES), "ball": {"points": [], "status": "insufficient"}}
    features = model_features(result, "7-iron")
    assert features["club_7-iron"] == 1
    assert features["club_driver"] == 0
    assert features["ballImageSpeed"] is None


@pytest.mark.skipif(
    not Path("models/pose_landmarker_lite.task").is_file(),
    reason="Download the pose artifact to run real MediaPipe/FFmpeg smoke validation.",
)
def test_real_pipeline_on_blank_video_returns_no_pose_or_carry(tmp_path):
    from vision.pipeline import analyze, FootageError

    source = tmp_path / "blank.mp4"
    writer = cv2.VideoWriter(str(source), cv2.VideoWriter_fourcc(*"mp4v"), 30, (320, 240))
    for _ in range(45):
        writer.write(np.zeros((240, 320, 3), dtype=np.uint8))
    writer.release()
    output = tmp_path / "annotated.mp4"
    result = analyze(source, output, None, "7-iron")
    assert output.is_file()
    assert result["pose"]["coverage"] == 0
    assert result["phases"] == []
    assert result["prediction"]["carryYards"] is None
    assert result["ball"]["status"] == "not_requested"
    with pytest.raises(FootageError):
        analyze(tmp_path / "missing.mp4", tmp_path / "missing-out.mp4", None, "7-iron")
