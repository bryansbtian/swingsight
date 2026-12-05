# Machine Learning Pipeline

## Data Boundary

User footage is private application data, not training data. There is no automatic training
consent, ingestion job, or feedback loop from the product. Copying footage to a training
dataset requires a separately documented consent and deletion process. Do not place private
videos, labels, feature exports, model artifacts, or identifiable session IDs in Git.

Use a dedicated offline directory such as `datasets/consented-v1/`. Session identifiers must
represent the full recording session, not individual clips. Keep the same session ID across
all shots captured together. Preserve golfer IDs in an access-controlled research manifest
so later evaluations can also hold out golfers; this implementation only guarantees session
separation. Keep camera orientation, codec, slow-motion export behavior, phone, frame rate,
lighting, handedness, club, and launch-monitor device in that research manifest.

## Label Contract

The ingestion CSV requires:

```csv
video_path,session_id,club,carry_yards,label_source,consent,roi_x,roi_y
```

No sample distance rows are shipped. `video_path` must resolve inside `--dataset-root`.
`club` must match an application club ID, `carry_yards` must be a real measured carry between
1 and 450, and `label_source` must identify the measurement device/provenance. `consent`
must be the literal `true`, reflecting recorded consent, not a default. Optional `roi_x`
and `roi_y` are normalized first-frame ball coordinates. Ingestion validates these fields
but cannot independently verify the truth of a label or consent record.

```powershell
.venv/Scripts/python.exe -m vision.dataset --dataset-root datasets/consented-v1 --labels datasets/consented-v1/labels.csv --output datasets/features-v1.jsonl
.venv/Scripts/python.exe -m vision.train --features datasets/features-v1.jsonl --output models/carry --version carry-v1 --feature-set pose
```

Ingestion runs exactly the same extraction functions as inference. Its output is JSONL with
the versioned feature schema, session ID, club, measured label, provenance, and consent.
An interrupted ingestion leaves a partial file; remove that partial export explicitly before
starting again. The output path is never silently overwritten.

## Features And Reliability

The `image-plane-v1` feature set includes the estimated backswing/downstroke timing ratio,
durations, normalized shoulder/hip width changes, a wrist speed proxy in torso lengths per
second, and a left-elbow angle at the estimated transition. Aspect ratio is corrected before
computing pose features. Width changes are viewpoint-dependent motion proxies, not 3D
rotation angles. There is no handedness detection; the elbow is always the left arm.

Ball features are normalized image speed, image-plane direction, and track continuity score.
No ball speed in mph, physical launch angle, spin, or reconstructed flight is produced. The
tracker needs a clear stationary ball in the first frame; ambiguous contours, occlusion,
camera movement, and missed detections can cause failure or false tracks. The continuity
score is **not** a calibrated probability that a detected object is the ball.

Frames use container FPS and index-derived timestamps. Variable-frame-rate footage and
slow-motion exports can distort timing. A fixed-camera native high-frame-rate clip is the
intended input. The worker samples pose at up to 60 FPS and tracks the ball on every decoded
frame, accepting source metadata between 10 and 240 FPS. It does not detect every kind of
bad footage or identify which person is the golfer when multiple people appear.

## Training And Evaluation

Training requires at least 100 complete pose-feature examples across 12 sessions. Those are
engineering minimums, not statistical evidence that a useful model can be learned. Sessions
are split approximately 60/20/20 into training, calibration, and test. No clip from a session
crosses partitions. Test metrics never drive automatic model selection. Choose `pose` or
`pose_ball` before training; the manifest reports both where enough complete rows exist.

Each candidate needs at least 40 training, 20 calibration, and 20 test examples. The combined
candidate uses complete ball tracks. Because its available subset can differ from pose-only,
each report includes a matched mean-distance baseline, counts, and session counts. Do not
compare headline errors without considering those subsets and the clubs/golfers represented.

The fitted model is frozen before calibration. A split-conformal residual radius is computed
at nominal 90% coverage using disjoint calibration sessions, then coverage is measured on test
sessions. The UI identifies that coverage as nominal, not guaranteed. Session-correlated
shots are not independent calibration samples; the current interval is exploratory and does
not provide a recording-session-level coverage guarantee. A deployment study should use
cluster-aware calibration, golfer-held-out evaluation, club-stratified metrics, sample-size
analysis, and external prospective testing before publishing consumer accuracy claims.

Artifacts include `model.ubj` and `manifest.json` with a unique version, exact feature list,
artifact checksum, training feature support, represented clubs, split IDs, interval metadata,
MAE/RMSE, comparison baselines, and limitations. Versions cannot be overwritten by training.
Protect manifests because session identifiers may be sensitive.

## Promotion And Inference

Models are initially `approvedForInference: false`. Review data provenance, licenses,
leakage, calibration, errors by club/camera/golfer, and the held-out report before running:

```powershell
.venv/Scripts/python.exe -m vision.approve_model models/carry/carry-v1 --reviewed-data-and-licenses
```

Promotion rejects reports with fewer than three test sessions or 30 test swings, no
improvement over the matched baseline, or less than 80% measured interval coverage. These
conservative release gates still do not certify commercial accuracy. Version approved
manifests through your private model registry and mount the chosen immutable directory
read-only. Set `CARRY_MODEL_DIR` and restart workers. Do not expose model promotion as a user
API, and do not promote the synthetic unit-test artifacts.

Inference verifies artifact integrity and feature version, requires an approved model,
represented club, at least 70% pose coverage, plausible phase timing, all required features,
and features within observed training ranges. It abstains when those checks fail. No actual
launch-monitor label is required at inference. Simple min/max support checks do not detect
all distribution shift; this remains a model validation responsibility.

## Public-Dataset Study

An offline study, kept outside this repository, trains and evaluates carry models on CaddieSet's
published launch-monitor labels with leave-one-golfer-out validation. Those models use
CaddieSet's precomputed HRNet features, not `image-plane-v1`, and their feature compatibility
with MediaPipe inference is not demonstrated. They are never written in this pipeline's artifact
format, never approved, and never loaded by `vision/predict.py`.

## Missing Dependency

No real paired golf dataset was provided. Consequently no product carry model, accuracy
claim, empirically established prediction interval, or measured golf-tracking accuracy is
included. Synthetic tests prove pipeline mechanics only and are isolated in temporary test
directories. They are never loaded into product inference.
