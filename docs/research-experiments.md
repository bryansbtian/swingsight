# Research Experiments: GolfDB And CaddieSet

Offline EECS 442 course-project experiments, run 2026-12-03. All numbers below come from the
artifacts in `output/experiments/` (gitignored) produced by the commands at the end of this
page. Nothing here changes product behavior: **product carry prediction remains disabled**.

## Datasets

| Dataset   | Source                                                    | What Is Actually Available                                                                                                  |
| --------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| GolfDB    | [wmcnally/GolfDB](https://github.com/wmcnally/GolfDB)     | 1,400 cropped 160x160 swing clips (Google Drive `videos_160`), 8 annotated events per clip, 4 official splits, no ball data |
| CaddieSet | [damilab/CaddieSet](https://github.com/damilab/CaddieSet) | One CSV: 1,757 rows of per-event swing features plus launch-monitor outcomes for 8 golfers. **No videos or joints**         |

Papers: McNally et al., CVPRW 2019; Jung et al., CVPRW 2025
([arXiv 2508.20491](https://arxiv.org/abs/2508.20491)). Licensing is reviewed in
[Third-Party Licenses](licenses.md#research-datasets-and-weights). GolfDB is non-commercial.

### CaddieSet Findings That Constrain Every Result

- **Views duplicate shots.** 803 of 830 DTL rows match a FACEON row on every ball outcome, so
  the two views are mostly the same shots filmed twice. They are modeled separately and never
  pooled.
- **Carry units are undocumented.** The paper, repository, and GitHub issues give no units.
  BallSpeed read as mph would mean about 3 carry units per mph, which is physically implausible,
  so BallSpeed is almost certainly m/s. Carry read as yards (driver median 1.37 yd per mph) or
  meters (1.50 yd per mph) are both plausible for amateurs. **Errors are therefore reported in
  dataset carry units, not verified yards.** If the source used meters, multiply by 1.0936.
- **Features are unreproducible as published.** Joints came from Faster R-CNN plus HRNet
  (COCO-17), scaled by bounding-box width, on events from a fine-tuned SwingNet. The paper gives
  one-line descriptions but no equations, sign conventions, or handedness rules.
- **Angles are quantized.** For example, `3-RIGHT-LEG-ANGLE` takes only 40 distinct values and
  is exactly 180.0 in 40% of rows, consistent with integer heatmap coordinates.
- **Cleaning.** 11 `#NAME?` spreadsheet errors and 11 infinite ratios (zero denominators) became
  missing values; 6 exact duplicate rows were removed (1,751 remain).
- **No timing.** Each feature is a snapshot at one event, so tempo and backswing or downswing
  duration cannot be studied against carry.

## Carry-Distance Prediction (CaddieSet)

Protocol: leave-one-golfer-out cross-validation (8 folds), seed 442, fixed hyperparameters chosen
before evaluation, and all imputation and scaling inside the training-fold pipeline. Club is an
input because the product user selects it. Metrics pool out-of-fold predictions.

| View   | Model              | MAE   | RMSE   | R²     |
| ------ | ------------------ | ----- | ------ | ------ |
| FACEON | Mean Baseline      | 28.47 | 32.69  | -0.03  |
| FACEON | Club Mean Baseline | 21.62 | 27.45  | 0.27   |
| FACEON | Linear Regression  | 41.45 | 176.74 | -29.14 |
| FACEON | Random Forest      | 22.18 | 28.22  | 0.23   |
| FACEON | XGBoost            | 22.33 | 28.34  | 0.23   |
| DTL    | Mean Baseline      | 30.05 | 33.88  | -0.02  |
| DTL    | Club Mean Baseline | 20.98 | 27.15  | 0.34   |
| DTL    | Linear Regression  | 20.66 | 26.47  | 0.37   |
| DTL    | Random Forest      | 20.91 | 26.26  | 0.38   |
| DTL    | XGBoost            | 19.62 | 25.07  | 0.44   |

Interpretation:

- Pose features add little beyond knowing the club when the golfer is unseen. On FACEON no
  learned model beats the per-club mean; on DTL, XGBoost improves on it by about 1.4 units.
- Unregularized linear regression extrapolates badly to unseen golfers on FACEON (one held-out
  golfer drives the RMSE of 176.74).
- Error varies strongly by golfer (fold MAE SD about 14 to 16 units). Golfers 7 and 8 are hardest.
- **Leakage matters.** Random shot-level 5-fold splits report MAE 13.93 (FACEON) and 14.20 (DTL)
  with R² near 0.7, 28% to 38% lower error than golfer-held-out evaluation.
- Club indicators dominate held-out permutation importance; the strongest pose features are
  `0-STANCE-RATIO` and `4-HIP-SHIFTED` (FACEON), and `3-SHOULDER-ANGLE` and `4-SPINE-ANGLE` (DTL).

### Ablation (Best Of Linear Regression, Random Forest, XGBoost; MAE)

| Feature Set                             | FACEON | DTL   |
| --------------------------------------- | ------ | ----- |
| All Pose + Club                         | 22.18  | 19.62 |
| Upper Body + Club                       | 21.73  | 21.50 |
| Lower Body + Club                       | 23.33  | 19.76 |
| MediaPipe-Reproducible Angles + Club    | 21.20  | 18.57 |
| Club Only                               | 21.54  | 20.97 |
| All Pose (No Club)                      | 24.32  | 19.86 |
| Upper Body (No Club)                    | 23.97  | 21.30 |
| Lower Body (No Club)                    | 27.85  | 24.85 |
| MediaPipe-Reproducible Angles (No Club) | 28.51  | 28.40 |

Picking the best of three models per row on the same folds slightly flatters each row; the full
per-model table is in `output/experiments/carry/ablation.md`. Swing-timing features and
smoothing ablations are **not possible** on CaddieSet (no frame times or raw joint sequences).

## Feature Compatibility (Why Product Carry Stays Disabled)

Our MediaPipe reimplementation of CaddieSet's three-joint angles was measured on GolfDB clips
at the annotated events and compared with CaddieSet's distributions (`compatibility/`).

- FACEON: 5 of 9 angles pass a loose screen (median shift within half an IQR and KS at most
  0.3). `1-LEFT-ARM-ANGLE` (median 149.7 versus 168.5), `2-LEFT-ARM-ANGLE`, and
  `4-RIGHT-ARMPIT-ANGLE` (61.4 versus 39.7) clearly disagree.
- DTL: 3 of 8 pass. `3-RIGHT-ARM-ANGLE` (98.4 versus 73.1) disagrees most.
- GolfDB golfers are professionals and CaddieSet golfers are amateurs, so these comparisons
  confound population with measurement differences; agreement would still not prove shot-level
  equivalence.
- On GolfDB's sample video the FACEON and DTL research models output 167 and 217 units for the
  same swing, with every feature inside training range. Range checks alone cannot catch this.

**Verdict: compatibility is not demonstrated.** No public dataset pairs video with CaddieSet
labels. `vision/predict.py` and `vision/approve_model.py` were not modified, no research model was
approved, and the application continues to report that no evaluated carry model is deployed.

## Swing Event Detection (GolfDB)

MediaPipe Pose Lite (same model and thresholds as the product worker) found a person in 99.7%
of frames across all 1,400 clips. PCE uses GolfDB's tolerance,
`max(1, round((impact - address) / 30))` frames.

| Detector (Split 1, 350 Clips)             | PCE   | Mean Abs Frame Error | Median |
| ----------------------------------------- | ----- | -------------------- | ------ |
| SwingNet Published Weights (RGB, Argmax)  | 0.715 | 5.46                 | 1      |
| SwingNet Published Weights (RGB, Ordered) | 0.717 | 5.22                 | 1      |
| Pose BiGRU, Smoothed, Ordered (Ours)      | 0.776 | 3.15                 | 1      |
| Pose BiGRU, Raw, Ordered (Ours)           | 0.773 | 3.28                 | 1      |
| Product Wrist Heuristic (6 Mapped Events) | 0.064 | 25.20                | 11     |

- SwingNet reproduces its README's PCE of 0.715 exactly, validating the scoring code.
- Across all 4 official splits: smoothed 0.769 ± 0.011, raw 0.765 ± 0.015 (ordered decoding).
  **Smoothing gives no meaningful gain** for the learned model; the paired difference is within
  split-to-split variation.
- **Unseen golfers** (GroupKFold by player): PCE 0.746 to 0.770 across 4 folds, close to the
  official splits, which do share players.
- As in SwingNet, Address and Finish are hardest (about 0.33 PCE): their annotations are less
  precisely defined than mid-swing events, which exceed 0.9.
- The product's wrist heuristic finds a swing in only 38% of clips and scores PCE 0.06. GolfDB
  clips start at address and include slow motion, which hurts its onset rule, but this is a
  real weakness of the current product phase estimates.

Configuration: 13 joints, hip-centered and torso-scaled, with velocities and visibility (65
inputs); 2-layer bidirectional GRU (hidden 128); class-weighted cross-entropy; random mirroring
for handedness; 40 epochs on random 160-frame windows; full-clip evaluation. Ordered decoding
selects the most probable non-decreasing event sequence by dynamic programming.

## End-To-End Research Workflow

`vision.research.run_video` runs MediaPipe, the learned event detector, CaddieSet-style angles,
the research carry model, and an overlay render on one video. On GolfDB's `test_video.mp4`
(down-the-line, 30 FPS) it detected pose in every frame, produced ordered events (Top at frame
118, Impact at 146, tempo 2.75), wrote a skeleton overlay, and returned
`disabled_incompatible_features` with a labeled diagnostic output only.

## Limitations

- CaddieSet carry units are unverified, and its 8 golfers make golfer-level conclusions fragile.
- The compatibility study cannot separate pose-model differences from population differences.
- Event models were trained on cropped, mostly professional broadcast clips at about 30 FPS;
  smartphone footage, high frame rates, and amateur swings are untested beyond one sample.
- The left-handed swap for face-on features uses a simple hands-versus-hips rule at the top.
- No experiment here establishes product carry accuracy, and none of it approaches
  launch-monitor accuracy.

## Reproduce

```powershell
.venv/Scripts/python.exe -m pip install -r vision/requirements-research.txt
git clone --depth 1 https://github.com/wmcnally/GolfDB datasets/external/golfdb
git clone --depth 1 https://github.com/damilab/CaddieSet datasets/external/caddieset
.venv/Scripts/gdown.exe 1uBwRxFxW04EqG87VCoX3l6vXeV5T5JYJ -O datasets/external/golfdb_downloads/videos_160.zip
.venv/Scripts/gdown.exe 1MBIDwHSM8OKRbxS8YfyRLnUBAdt0nupW -O datasets/external/golfdb_downloads/swingnet_1800.pth.tar
Expand-Archive datasets/external/golfdb_downloads/videos_160.zip datasets/external/golfdb_videos
.venv/Scripts/python.exe -m vision.research.carry_experiments
.venv/Scripts/python.exe -m vision.research.golfdb_pose --workers 10
.venv/Scripts/python.exe -m vision.research.golfdb_swingnet
.venv/Scripts/python.exe -m vision.research.golfdb_events
.venv/Scripts/python.exe -m vision.research.compatibility
.venv/Scripts/python.exe -m vision.research.golfdb_overlays
.venv/Scripts/python.exe -m vision.research.run_video datasets/external/golfdb/test_video.mp4 --club driver --view DTL
```

The event experiments (12 CPU training runs) took about 85 minutes and the carry experiments
about 7 minutes on a 16-thread laptop CPU.
