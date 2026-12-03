# Third-Party Software And Model Review

This inventory records engineering findings, not legal clearance. Review the exact artifacts
and deployment/distribution model with qualified counsel before a commercial release.
The npm lockfile and pinned Python requirements identify installed direct versions; retain a
full transitive inventory/SBOM with each release. Python transitive dependencies are not yet
hash-locked, so resolve and archive a platform-specific locked wheel set for production.

| Component                                              | Published License / Review Note                                                                                                             | Primary Source                                                                                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React, Vite, Fastify, Tailwind, Zod, pg, Vitest, Inter | MIT, except Inter font under SIL OFL 1.1; preserve notices                                                                                  | Installed package license files and [Inter](https://github.com/rsms/inter/blob/master/LICENSE.txt)                                                                                 |
| Lucide Icons                                           | ISC                                                                                                                                         | [Lucide License](https://github.com/lucide-icons/lucide/blob/main/LICENSE)                                                                                                         |
| Playwright                                             | Apache-2.0                                                                                                                                  | [Playwright License](https://github.com/microsoft/playwright/blob/main/LICENSE)                                                                                                    |
| MediaPipe Framework                                    | Apache-2.0; code license is distinct from model artifact review                                                                             | [MediaPipe License](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE)                                                                                               |
| Pose Landmarker Lite V1                                | Downloaded separately from Google; record artifact, model card, and applicable weight terms before redistribution                           | [Pose Landmarker Models](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker#models), [Model Garden](https://developers.google.com/edge/tensor-sdk/model-garden) |
| OpenCV 4.13                                            | Apache-2.0; Python build scripts MIT; bundled libraries have separate notices                                                               | [OpenCV License](https://opencv.org/license/), [Python Packaging](https://github.com/opencv/opencv-python)                                                                         |
| XGBoost                                                | Apache-2.0                                                                                                                                  | [XGBoost License](https://github.com/dmlc/xgboost/blob/master/LICENSE)                                                                                                             |
| scikit-learn                                           | BSD-3-Clause                                                                                                                                | [scikit-learn License](https://github.com/scikit-learn/scikit-learn/blob/main/COPYING)                                                                                             |
| NumPy                                                  | BSD-3-Clause, with bundled-library notices                                                                                                  | [NumPy License](https://github.com/numpy/numpy/blob/main/LICENSE.txt)                                                                                                              |
| Psycopg                                                | LGPL-3.0; binary/libpq distribution obligations require review                                                                              | [Psycopg License](https://github.com/psycopg/psycopg/blob/master/LICENSE.txt)                                                                                                      |
| PostgreSQL                                             | PostgreSQL License                                                                                                                          | [PostgreSQL License](https://www.postgresql.org/about/licence/)                                                                                                                    |
| FFmpeg / libx264                                       | FFmpeg is generally LGPL, but the selected libx264-enabled binary is GPL; distribution and codec/patent obligations require explicit review | [FFmpeg Legal](https://ffmpeg.org/legal.html), [x264](https://www.videolan.org/developers/x264.html)                                                                               |

## Pose Artifact

The downloader selects the versioned official URL:

```text
https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
SHA256: 59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a
```

The source is Google's Pose Landmarker documentation. The general MediaPipe pose listing
in Model Garden identifies Apache-2.0, but a framework license or a different artifact's
listing must not be assumed to settle all terms for this exact downloaded bundle. Record
the exact weight license, model card, and notices in the release archive. The artifact stays
out of Git; the Docker worker downloads it at build time and verifies its digest.

## Release Inventory

```powershell
npm audit
npm sbom --sbom-format cyclonedx
.venv/Scripts/python.exe -m pip check
.venv/Scripts/python.exe -m pip_audit
ffmpeg -version
```

The Linux/Windows baseline uses the smaller CPU-only XGBoost package, following the
[official installation guidance](https://xgboost.readthedocs.io/en/stable/install.html), and
does not require CUDA or NCCL. macOS uses the standard CPU-capable package.

Archive output in an access-controlled release record. Review transitive wheel licenses and
the FFmpeg distribution's source/notice requirements. A clean vulnerability audit is not
a license audit or security certification. No third-party customer data or golf videos are
bundled. There is no claim that a trained model's license permits commercial use until the
owner has reviewed the training-data and model-artifact rights.
