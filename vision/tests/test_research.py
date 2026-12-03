"""Research tooling behavior on synthetic inputs. These tests never need the public datasets."""

import numpy as np
import pandas as pd
import pytest

pytest.importorskip("torch")
pytest.importorskip("pandas")

from vision.research import caddieset  # noqa: E402
from vision.research.caddie_features import event_features, joint_angle, swap_sides  # noqa: E402
from vision.research.carry_experiments import ClubMeanRegressor  # noqa: E402
from vision.research.golfdb_events import (  # noqa: E402
    decode_argmax,
    decode_ordered,
    frame_features,
    mirror,
    score_predictions,
    tolerance,
)


def synthetic_csv(path):
    rows = [
        {"View": "FACEON", "ClubType": "W1", "Carry": 200.0, "GolferId": 1, "0-SHOULDER-ANGLE": 10.0},
        {"View": "FACEON", "ClubType": "I7", "Carry": 120.0, "GolferId": 1, "0-SHOULDER-ANGLE": "#NAME?"},
        {"View": "FACEON", "ClubType": "I7", "Carry": 125.0, "GolferId": 2, "0-SHOULDER-ANGLE": "inf"},
        {"View": "FACEON", "ClubType": "I7", "Carry": 125.0, "GolferId": 2, "0-SHOULDER-ANGLE": "inf"},
    ]
    for column in caddieset.OUTCOME_COLUMNS:
        for row in rows:
            row.setdefault(column, 1.0)
    pd.DataFrame(rows).to_csv(path, index=False)


def test_caddieset_cleaning_marks_spreadsheet_errors_and_infinities_missing(tmp_path):
    synthetic_csv(tmp_path / "caddie.csv")
    frame, report = caddieset.load(tmp_path / "caddie.csv")
    assert report["coercedSpreadsheetErrors"] == {"0-SHOULDER-ANGLE": 1}
    # Infinities are counted on the raw file, before the duplicated row is removed.
    assert report["infiniteValuesSetMissing"] == {"0-SHOULDER-ANGLE": 2}
    assert report["exactDuplicateRowsDropped"] == 1
    assert frame["0-SHOULDER-ANGLE"].isna().sum() == 2
    assert np.isfinite(frame["0-SHOULDER-ANGLE"].dropna()).all()


def test_outcomes_never_become_features(tmp_path):
    synthetic_csv(tmp_path / "caddie.csv")
    frame, _ = caddieset.load(tmp_path / "caddie.csv")
    columns = caddieset.feature_columns(frame)
    assert not set(columns) & set(caddieset.OUTCOME_COLUMNS)
    matrix = caddieset.design_matrix(frame, columns, include_club=True)
    assert "BallSpeed" not in matrix.columns and "Carry" not in matrix.columns


def test_feature_groups_partition_body_regions():
    columns = ["0-SHOULDER-ANGLE", "3-RIGHT-LEG-ANGLE", "0-STANCE-RATIO", "1-LEFT-ARM-ANGLE"]
    assert caddieset.select(columns, "upper") == ["0-SHOULDER-ANGLE", "1-LEFT-ARM-ANGLE"]
    assert caddieset.select(columns, "lower") == ["3-RIGHT-LEG-ANGLE"]
    assert caddieset.select(columns, "reproducible") == ["3-RIGHT-LEG-ANGLE", "1-LEFT-ARM-ANGLE"]
    assert caddieset.select(columns, "all") == columns


def test_club_mean_baseline_uses_training_club_means_and_falls_back_to_global():
    train = pd.DataFrame({"club_W1": [1.0, 1.0, 0.0], "club_I7": [0.0, 0.0, 1.0], "club_I9": [0.0, 0.0, 0.0]})
    model = ClubMeanRegressor().fit(train, np.array([200.0, 220.0, 130.0]))
    test = pd.DataFrame({"club_W1": [1.0, 0.0, 0.0], "club_I7": [0.0, 1.0, 0.0], "club_I9": [0.0, 0.0, 1.0]})
    assert model.predict(test).tolist() == pytest.approx([210.0, 130.0, 550.0 / 3])


def test_ordered_decoding_enforces_event_order_where_argmax_does_not():
    probabilities = np.full((20, 9), 0.01)
    for event, frame in enumerate([2, 4, 6, 8, 10, 12, 14, 16]):
        probabilities[frame, event] = 0.5
    # A spurious late peak for Address tempts independent argmax decoding past later events.
    probabilities[18, 0] = 0.9
    assert decode_argmax(probabilities)[0] == 18
    ordered = decode_ordered(probabilities)
    assert ordered.tolist() == [2, 4, 6, 8, 10, 12, 14, 16]
    assert np.all(np.diff(ordered) >= 0)


def test_golfdb_tolerance_and_missing_predictions_count_as_incorrect():
    events = np.array([0, 10, 20, 30, 40, 90, 100, 110])
    assert tolerance(events) == 3
    deltas, correct = score_predictions(
        [{"events": events, "predicted": events + 3}, {"events": events, "predicted": np.full(8, np.nan)}]
    )
    assert correct[0].all()
    assert not correct[1].any()
    assert np.isnan(deltas[1]).all()


def test_frame_features_are_translation_and_scale_invariant():
    rng = np.random.default_rng(0)
    landmarks = rng.uniform(0.3, 0.6, size=(30, 33, 3))
    landmarks[:, :, 2] = 1.0
    shifted = landmarks.copy()
    shifted[:, :, :2] = shifted[:, :, :2] * 0.5 + 0.2
    assert np.allclose(frame_features(landmarks), frame_features(shifted), atol=1e-4)


def test_missing_pose_frames_are_interpolated_not_zeroed():
    landmarks = np.zeros((10, 33, 3))
    landmarks[:, :, 0] = np.linspace(0.2, 0.8, 10)[:, None]
    landmarks[:, :, 1] = 0.5
    landmarks[:, [11, 12], 1] = 0.3
    landmarks[:, :, 2] = 1.0
    landmarks[4] = np.nan
    features = frame_features(landmarks, smoothing=False)
    assert np.isfinite(features).all()


def test_mirroring_swaps_sides_and_preserves_joint_angles():
    points = np.zeros((33, 3))
    points[:, 2] = 1
    points[11, :2], points[13, :2], points[15, :2] = [0.4, 0.3], [0.4, 0.5], [0.6, 0.5]
    assert joint_angle(points, 11, 13, 15) == pytest.approx(90.0)
    flipped = mirror(points[None])[0]
    assert joint_angle(flipped, 12, 14, 16) == pytest.approx(90.0)
    assert np.allclose(swap_sides(points)[12], points[11])


def test_aspect_ratio_correction_changes_non_square_angles():
    points = np.zeros((33, 3))
    points[:, 2] = 1
    points[11, :2], points[13, :2], points[15, :2] = [0.4, 0.3], [0.5, 0.4], [0.6, 0.3]
    assert joint_angle(points, 11, 13, 15) == pytest.approx(90.0)
    assert joint_angle(points, 11, 13, 15, aspect_ratio=16 / 9) != pytest.approx(90.0)


def test_undetected_pose_yields_missing_features_not_zero():
    landmarks = np.full((5, 33, 3), np.nan)
    values = event_features(landmarks, [0, 1, 2, 3, 4, 4, 4, 4], ["1-LEFT-ARM-ANGLE"])
    assert np.isnan(values["1-LEFT-ARM-ANGLE"])
