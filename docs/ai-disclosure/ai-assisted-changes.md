# AI-Assisted Changes

This record supports academic disclosure for the EECS 442 project. All files below were written
by Claude Code (`claude-opus-5-5`) on 2026-12-03 in response to the
[preserved prompt](2026-12-03-prompt.md). The student reviews, runs, and remains responsible for
them. The academic report itself was not AI-written by this session.

## Files Created

| File                                   | Purpose                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------- |
| `vision/research/__init__.py`          | Marks the research-only boundary (non-commercial data, never imported by the worker)        |
| `vision/research/common.py`            | Paths, seed, and the MediaPipe landmark adapter (same Lite model and thresholds as product) |
| `vision/research/golfdb_pose.py`       | Parallel MediaPipe landmark extraction for all 1,400 GolfDB clips                           |
| `vision/research/golfdb_events.py`     | Pose BiGRU event detector, ordered decoding, product-heuristic baseline, PCE evaluation     |
| `vision/research/golfdb_swingnet.py`   | Runs the published SwingNet checkpoint as an RGB reference                                  |
| `vision/research/golfdb_overlays.py`   | Example GolfDB overlay videos with annotated and predicted events                           |
| `vision/research/caddieset.py`         | CaddieSet loading, cleaning, unit check, view overlap, feature groups                       |
| `vision/research/carry_experiments.py` | Golfer-held-out carry models, ablations, leakage check, plots, saved research models        |
| `vision/research/caddie_features.py`   | MediaPipe reimplementation of CaddieSet's three-joint angles                                |
| `vision/research/compatibility.py`     | MediaPipe versus CaddieSet feature distribution study                                       |
| `vision/research/run_video.py`         | End-to-end research workflow on one video with a diagnostic, disabled carry output          |
| `vision/research/overlay.py`           | Skeleton and event overlay rendering                                                        |
| `vision/research/reporting.py`         | Table and figure helpers                                                                    |
| `vision/requirements-research.txt`     | Research-only dependencies (pandas, matplotlib, gdown, CPU PyTorch)                         |
| `vision/tests/test_research.py`        | Synthetic tests for cleaning, leakage guards, decoding, scoring, and feature geometry       |
| `docs/research-experiments.md`         | Dataset sources, configurations, results, blockers, and reproduction commands               |
| `docs/ai-disclosure/*`                 | This record and the verbatim prompt                                                         |

## Files Modified

| File                       | Change                                                               |
| -------------------------- | -------------------------------------------------------------------- |
| `docs/licenses.md`         | Research dataset and weight licensing review                         |
| `docs/status.md`           | Research results and the reason product carry remains disabled       |
| `docs/machine-learning.md` | Pointer to the public-dataset study and its compatibility conclusion |
| `README.md`                | Research experiment section                                          |

## Not Modified

The product worker, `vision/predict.py`, `vision/approve_model.py`, the API, and the UI were left
unchanged on purpose. The requested carry integration was blocked by the compatibility finding,
and enabling it would have bypassed the existing approval safeguards.

## Human Decisions Required

- Confirm CaddieSet carry units with the authors (yards or meters are both plausible).
- Decide whether to request the CaddieSet videos (GitHub issue #1 asks for them) or collect
  paired smartphone footage with launch-monitor labels, which is what product carry would need.

## Presentation (Second Prompt)

Created from the [presentation prompt](2026-12-03-presentation-prompt.md). Details, data
provenance, and verification are in [presentation/ai-usage.md](../../presentation/ai-usage.md).

| File                                                   | Purpose                                                              |
| ------------------------------------------------------ | -------------------------------------------------------------------- |
| `presentation/build/collect_data.py`                   | Collects slide numbers from `output/experiments/` and crops captures |
| `presentation/build/build-deck.mjs`                    | pptxgenjs deck generator; also writes `speaker-notes.md`             |
| `presentation/build/notes.json`                        | Speaker notes source with speakers and time budgets                  |
| `presentation/build/capture-app.mjs`                   | Playwright capture of the real app with a throwaway local account    |
| `presentation/build/finalize.py`                       | Strips ZIP folder entries and exports the PDF through PowerPoint     |
| `presentation/*.pptx`, `*.pdf`, `*.md`                 | Deliverables                                                         |
| `docs/ai-disclosure/2026-12-03-presentation-prompt.md` | Verbatim presentation prompt                                         |
| `.prettierignore`                                      | Excludes verbatim prompts and generated presentation files           |
