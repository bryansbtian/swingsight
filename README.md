# SwingSight

Your Swing. Our Vision.

SwingSight turns short smartphone golf videos into private swing playback, 2D pose overlays,
estimated phase timing, image-plane ball tracks when detectable, and a saved practice history.
The application includes a real asynchronous CV worker and a separate, session-split XGBoost
training pipeline. **No carry model or labeled golf dataset is supplied. Carry remains
unavailable until you train, review, approve, and deploy a real model.**

This is an implemented foundation for a commercial product, not evidence of commercial
measurement accuracy. See [Capabilities And Limitations](docs/status.md) before planning a release.

## Template Inspection

`E:\Projects\template` was inspected before implementation. It contains `AGENTS.md`, two
README files, and GitHub CI, CodeQL, Dependabot, and security-policy files. There is no
frontend, backend, authentication, database, package manifest, or deployment system in that
template. SwingSight retains the supplied workflows and style rules, fills the CI setup
block, and adds only the application infrastructure that was absent. The original template
was not edited or copied with Git history, credentials, or customer data.

## Development Setup

Prerequisites: Node.js 24, Python 3.13, FFmpeg with `libx264`, Docker Desktop or PostgreSQL 17.
Commands below use PowerShell on Windows. On Linux/macOS, activate `.venv/bin/activate`
instead of using `.venv/Scripts/python.exe`.

```powershell
npm ci
node scripts/setup.mjs
docker compose up -d db
npm run db:migrate
python -m venv .venv
.venv/Scripts/python.exe -m pip install --upgrade pip -r vision/requirements-dev.txt
.venv/Scripts/python.exe scripts/download-pose-model.py
```

The setup script creates an ignored local `.env` with a random media-signing secret and
preserves any existing `.env`. The database binds **127.0.0.1:55432**, avoiding other local
PostgreSQL installations. The model downloader pins the official artifact version and
verifies its SHA-256 before writing it. Internet access is required for initial installation
and the model download, not for processing videos.

## Run Locally

Run these in two terminals from the repository root:

```powershell
npm run dev
```

```powershell
.venv/Scripts/python.exe -m vision.worker
```

Open **http://localhost:5173**. Vite proxies `/api` to Fastify on port 3001. Development also
accepts `127.0.0.1` and `[::1]` loopback aliases on the configured origin's port. Register a local account, select a
club, and upload a 1 to 20 second MP4/MOV. Select the ball in the first frame if you want to
attempt tracking. The worker updates the job in the background; return to Shot History to
review it. No external accounts or API keys are required.

Browser recording requires a secure context and browser MP4 encoding support. Unsupported
browsers explain how to upload a native camera recording instead. HEVC MOV preview depends
on the browser; unsupported preview still allows server-side analysis. H.264 MP4 is the
most compatible input. Source FPS may describe slow-motion
playback rather than the original capture rate, so capture metadata must be understood
before interpreting tempo.

For a fully containerized local installation:

```powershell
node scripts/setup.mjs
docker compose up --build -d
```

Then open **http://localhost:3001**. Compose is explicitly a local development configuration.
Its API also trusts **http://localhost:5173** so a running Vite frontend can proxy to the
container. Both local entry points accept loopback hostname aliases on their configured ports.
See [Deployment](docs/deployment.md) for production differences. It provisions separate
API, migration, worker, and PostgreSQL processes with a shared private video volume.

## Build

```powershell
npm run build
npm start
```

`dist/server` contains the API, `dist/client` the browser bundle, and `dist/db` the migrations.
`NODE_ENV=production` serves the bundle and requires an HTTPS `APP_ORIGIN`. For a local build
preview, set `SERVE_CLIENT=true` while retaining `NODE_ENV=development`, and set
`APP_ORIGIN=http://localhost:3001`. Never use that development configuration on a public host.

## Configuration

| Variable               | Purpose                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`         | PostgreSQL URL, server/worker only                                                                                    |
| `MEDIA_SIGNING_SECRET` | At least 32 random characters; never exposed to the browser                                                           |
| `APP_ORIGIN`           | Browser origin for CSRF enforcement; exact HTTPS origin in production, same-port HTTP loopback aliases in development |
| `DEV_APP_ORIGIN`       | Optional additional browser origin trusted only in development; Compose sets this to the Vite frontend on port 5173   |
| `PORT`                 | API port, default 3001                                                                                                |
| `STORAGE_DIR`          | Private shared directory, default `./storage`; never under the client root                                            |
| `MAX_UPLOAD_BYTES`     | Upload limit, default 100 MiB, configurable up to 200 MiB                                                             |
| `VIDEO_RETENTION_DAYS` | Video expiration, default 30, range 1 to 90                                                                           |
| `POSE_MODEL_PATH`      | Reviewed MediaPipe task artifact                                                                                      |
| `CARRY_MODEL_DIR`      | Optional explicitly approved versioned model directory                                                                |
| `WORKER_POLL_SECONDS`  | Idle worker poll interval, default 2                                                                                  |
| `SERVE_CLIENT`         | Serve built frontend in local build previews                                                                          |
| `TEST_DATABASE_URL`    | Dedicated migrated test database for API and queue tests                                                              |

No variable prefixed with `VITE_` is used for credentials. Invalid server configuration
fails startup. Retention expiration is enforced during media access even before the physical
cleanup runs.

## Testing

```powershell
npm run lint
npm run format:check
npm run typecheck
npm run test:coverage
npm run build
.venv/Scripts/python.exe -m ruff check vision scripts/download-pose-model.py
.venv/Scripts/python.exe -m ruff format --check vision scripts/download-pose-model.py
.venv/Scripts/python.exe -m pytest vision/tests -q
```

Enable database integration tests with a dedicated test database. No customer database
should be used for tests:

```powershell
docker exec swingsight-db-1 createdb -U swingsight swingsight_test
$env:TEST_DATABASE_URL='postgresql://swingsight:local-development-only@127.0.0.1:55432/swingsight_test'
$env:DATABASE_URL=$env:TEST_DATABASE_URL
npm run db:migrate
Remove-Item Env:DATABASE_URL
npm run test:coverage
.venv/Scripts/python.exe -m pytest vision/tests -q
```

API tests cover authentication, ownership, disguised and oversized uploads, durable enqueue,
signed range playback, failed-job retry, deletion, and truthful unavailable analytics. Python
tests cover tracking, missing features, session separation, artifact generation, queue leases,
recovery, and deletion during processing. The real MediaPipe/FFmpeg blank-video test runs when
the pose artifact exists. Tests skip their integration portions explicitly when prerequisites
are absent. Unit coverage gates apply to contracts, security primitives, and typography merging;
they are not a claim of full-application coverage.

With the normal development database, API, and worker running:

```powershell
npx playwright install chromium
npm run test:e2e
```

Playwright exercises registration, upload, real asynchronous blank-video processing, honest
unavailable results, history, and account deletion at desktop and mobile viewport sizes. It
does not validate golf accuracy or real smartphone camera permissions. Its test-only accounts
are deleted after each run.

## Architecture

```text
src/                 React UI, product components, CSS design tokens
shared/              Zod request/result contracts and TypeScript domain types
server/              Fastify API, authentication, private media, retention
db/migrations/       Ordered, checksummed PostgreSQL schema migrations
vision/              Offline CV worker, pose features, ball tracker, carry inference
vision/dataset.py    Separate consented training-data ingestion
vision/train.py      Session-disjoint training, evaluation, calibration, artifacts
tests/               Unit and database-backed API tests
vision/tests/        CV, training, and durable-worker tests
e2e/                 Browser product-flow tests
docs/                Deployment, ML data contract, licenses, limitations
```

History responses contain compact shot summaries; full landmark data loads only for an
individual shot. The UI never accesses PostgreSQL or private files directly. The API never decodes or analyzes
videos. Workers claim PostgreSQL jobs with `FOR UPDATE SKIP LOCKED`, heartbeat renewable
leases, retry transient failures up to three attempts with backoff, and abandon stale results.
Each analysis runs in a child process with a 10 minute limit. A deleted shot cannot be revived
by a late worker. Workers can scale on the same host/shared filesystem without adding Redis.
Multi-host storage and distributed API rate limiting require deliberate adapters before
horizontal API deployment.

The pose adapter uses MediaPipe's video landmarker API. Ball tracking is an isolated OpenCV
module with first-frame ROI, bright circular initialization, frame differencing, contour
candidates, directional consistency, ambiguity rejection, and missing-frame limits. It is a
candidate tracker, not an evaluated ball detector. The training entry point never reads the
application database or user-video directory automatically.

## Training And Model Deployment

See [Machine Learning Pipeline](docs/machine-learning.md). Provide separately consented swing
videos with real launch-monitor carry labels and stable recording-session identifiers. The
pipeline reports MAE/RMSE for mean-distance, pose-only, and pose-plus-ball models where data
supports them. It reserves disjoint calibration and test sessions and writes immutable model
artifacts. Approval is explicit and is not proof of product accuracy.

## Research Experiments

For the EECS 442 course project, `vision/research/` runs offline experiments on the public
GolfDB and CaddieSet datasets: golfer-held-out carry models, ablations, a MediaPipe feature
compatibility study, and pose-based swing event detection compared with SwingNet. Datasets,
outputs, and research models stay in gitignored `datasets/`, `output/`, and `models/`. Product
carry stays disabled because compatibility was not demonstrated. See
[Research Experiments](docs/research-experiments.md) for results and reproduction commands, and
[AI Disclosure](docs/ai-disclosure/ai-assisted-changes.md) for AI-assisted changes.

## Operations

Run `npm run retention` at least daily, or `node dist/server/retention.js` in a production
image. It deletes expired videos and aged orphan files, and prunes expired login sessions.
Shot/account deletion revokes access immediately and attempts physical deletion; a failed
filesystem cleanup is retried by the orphan sweep. Encryption at rest and backup retention
belong to the deployment configuration. See [Deployment](docs/deployment.md).

The template's five-check CI sequence is retained. The repository-specific block provisions
PostgreSQL, Python, FFmpeg, and the pose artifact before integration tests. CodeQL and
Dependabot remain enabled. No commits, remotes, or publication are created automatically.

## Contribution Rules

Create a branch from `main`, keep changes scoped, follow `AGENTS.md`, and run the repository
checks before proposing a pull request. Do not create commits unless explicitly asked.
Review dependency notices in [Third-Party Licenses](docs/licenses.md), including model
weights and the selected FFmpeg build, before distributing a commercial release.
