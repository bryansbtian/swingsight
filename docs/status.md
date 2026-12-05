# Capabilities And Limitations

## Implemented

| Area        | Available Behavior                                                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Interface   | Responsive landing, registration/login, dashboard, upload, viewer, history, analytics, account privacy/deletion                               |
| Recording   | MP4 browser recording when supported; camera permission and format failures are explained                                                     |
| Video       | MP4/MOV upload, preview, size/magic validation, private source and annotated playback, slow playback, approximate frame stepping              |
| Jobs        | Durable PostgreSQL queue, observable stages, lease heartbeat, crash recovery, retries, hard process time limit                                |
| Pose        | Real MediaPipe integration, 33 landmarks, skeleton overlays, 2D feature extraction, heuristic phases and tempo when sufficient                |
| Ball        | Optional first-frame ROI, OpenCV contour/motion tracker, image-plane trajectory, continuity score, explicit failure states                    |
| Carry       | Offline extraction, real-label contract, XGBoost training/comparisons, session split, interval calibration, approval/integrity/feature checks |
| History     | Stored shots/results, club/date filters, pagination, daily practice sessions, carry statistics only for available model predictions           |
| Privacy     | Ownership checks, private disk storage, short-lived authenticated playback, shot/account deletion, configurable video retention               |
| Engineering | Template CI/CodeQL/Dependabot, strict TS, request/result schemas, migrations, Dockerfiles, unit/integration/browser tests                     |

## Accuracy And Feature Limits

No trained golf carry model or labeled dataset is included. Distance predictions and carry
trends are deliberately empty. No radar-level performance, ball speed, spin, physical launch
angle, full 3D flight, or true 3D joint rotations are claimed.

Pose inference is pretrained. Swing phase identification is a wrist-motion heuristic without
a trained golf phase classifier or impact ground truth. It can reject or misclassify unusual
swings, occlusions, multiple people, camera movement, and slow-motion exports. A tempo result
does not establish correct biomechanical sequencing. There is no AI coaching integration.

Ball tracking is an unvalidated bright-object candidate tracker. A continuous track can be a
different bright object; its score is not calibrated detection confidence. It does not infer
an unseen ball path or carry from a missing track. The trajectory viewer shows observed
image-plane positions only, not a simulated 3D flight.

Browser frame inspection seeks by nominal frame duration and depends on codec support.
No decoder-accurate research frame browser is claimed. Source capture rate cannot always be
recovered from a slow-motion export. Native phone camera permission, codec behavior, and
orientation still need validation on a device matrix.

Practice sessions group shots by UTC date. Cross-shot comparisons currently use the shot list
and aggregate statistics; there is no synchronized side-by-side video comparison. No billing,
premium plans, email verification, account recovery, MFA, social login, or automated coaching
is implemented. Application data stays separate from training exports.

## Public-Dataset Research

Offline course-project experiments on GolfDB and CaddieSet are kept outside this repository.
They do not change the product:

- CaddieSet carry models evaluated with golfers held out do not meaningfully beat a per-club
  mean baseline, CaddieSet carry units are undocumented, and its features cannot be shown to
  match MediaPipe extraction. Product carry therefore remains disabled.
- A research pose-sequence event detector reaches PCE 0.776 on GolfDB split 1 (published
  SwingNet: 0.715). It is trained on non-commercial GolfDB data and is not used by the worker.
- On GolfDB the product's wrist heuristic finds a swing in only 38% of clips (PCE 0.06), so its
  phase and tempo estimates should be treated as weak.
- On 24 hand-labeled GolfDB clips the product ball tracker almost never initializes at 160 px
  (1 of 20 resting balls) and, even on 3x upscaled frames, finds 1 of 43 in-flight balls while
  reporting false moving tracks before impact. A research detector reaches 50% resting and 14%
  in-flight recall. Ball-motion features are not measurable from this footage, and no dataset pairs
  camera ball motion with carry, so pose plus ball carry prediction cannot be evaluated.

## Validation Scope

The test suite includes real database authorization/upload/media operations, queue lease
and crash handling, synthetic unit fixtures for tracker/training mechanics, and a real
MediaPipe/FFmpeg blank-video smoke test. Browser tests exercise desktop/mobile viewports
through the real background worker. These tests verify software behavior and abstention,
not real-golf accuracy. Real paired golf footage was not supplied, so accuracy, robustness,
calibration, and smartphone camera performance remain unvalidated.

See [Deployment](deployment.md) for remaining commercial release and operational work.
