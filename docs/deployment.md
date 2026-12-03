# Deployment And Operations

## Deployment Shape

Start with one API replica, PostgreSQL 17, and one or more resource-limited CPU workers on a
host with shared private storage. This avoids unnecessary queue infrastructure while
keeping HTTP independent from long-running vision work. Multiple workers use database
leases and `SKIP LOCKED`; a stale worker cannot commit another worker's result.

The supplied Compose file is local development only: its credentials are disposable,
its API uses HTTP, and ports bind to loopback. For a production installation:

1. Build and scan the API/worker images from a reviewed revision with `npm ci` and the pinned
   Python requirements. Preserve dependency notices and review the model/codec licenses.
2. Provision a private PostgreSQL database with a dedicated least-privilege runtime role,
   TLS, encrypted disks, backups, and tested restoration. Use a separate migration role.
3. Mount an encrypted private volume at `STORAGE_DIR` in both API and workers. UID 1000 owns
   the supplied images. Never expose the storage directory through a proxy, CDN, or static
   server. Raw source, annotated output, and transient files all live there.
4. Supply secrets through your deployment secret manager. Set `NODE_ENV=production`,
   `APP_ORIGIN=https://your-domain`, `DATABASE_URL`, a cryptographically random
   `MEDIA_SIGNING_SECRET`, `STORAGE_DIR`, `VIDEO_RETENTION_DAYS`, and the reviewed pose path.
   Leave `CARRY_MODEL_DIR` empty until a real approved model exists.
5. Run `node dist/server/migrate.js` once as a release job before API and workers. Migration
   checksums reject edits to already-applied migrations. Back up before schema changes;
   roll back the application only when its schema is compatible. Use forward migrations for
   data changes. Migration SQL runs transactionally under a database advisory lock.
6. Start `node dist/server/main.js` behind an HTTPS reverse proxy and start
   `python -m vision.worker`. Allow requests only from the configured origin. Restrict
   inbound API access to your proxy. Configure upload size and request timeout at both layers.
7. Schedule `node dist/server/retention.js` at least daily with the same environment/volume.
   An example local container command is `docker compose exec api node dist/server/retention.js`.
8. Confirm health, login, upload, completion, failure, range playback, deletion, expiration,
   and backup restoration in staging with representative real devices before routing users.

The worker consumes at most one analysis at a time per process, accepts up to 20 seconds and
4800 decoded frames, caps working resolution at 1280 on the long side, and limits each
analysis to 10 minutes. Keep worker containers unprivileged and apply CPU, memory, process,
and temporary-disk limits. Use an orchestrator restart policy. Observe real footage workloads
before setting throughput targets. `ffmpeg` encoding has an additional 180 second timeout.

## Security Properties

- Passwords use salted scrypt. Login tokens are random 256-bit values, stored only as SHA-256
  digests in PostgreSQL, with seven-day expiration. Production cookies are HttpOnly, Secure,
  SameSite Strict, and path-scoped. Logout revokes the current server-side session.
- Mutations require the configured Origin and a custom request header. Development HTTP
  loopback origins also allow `localhost`, `127.0.0.1`, and `[::1]` on the configured port.
  `DEV_APP_ORIGIN` optionally adds an explicit development frontend with the same loopback
  alias handling. Local Compose sets it to `http://localhost:5173` for the Vite proxy.
  Production ignores `DEV_APP_ORIGIN` and always requires an exact `APP_ORIGIN` match.
  No permissive CORS is enabled.
  All user records, media signing, playback, analytics, retries, and deletion
  enforce ownership. Media links also require the owner session and expire after five minutes.
- Filenames are generated on the server. Uploads require MP4/MOV filename extensions,
  matching magic bytes, bounded multipart parts and fields, and byte limits. The worker
  performs decode, duration, FPS, resolution, and frame-count checks. Metadata checks are
  not a malware scanner; native decoder vulnerabilities remain part of the worker attack
  surface and must be managed through patching and process/container isolation.
- The per-process limiter constrains login, registration, upload, and API traffic. Durable
  database checks serialize per-user quota decisions: five active jobs and 100 uploads in
  a rolling day. These are product guardrails, not a subscription system.
- Reverse-proxy trust is disabled. Rate limiting therefore sees the socket peer. Configure
  an edge limiter using the authenticated client IP and review proxy-specific trust before
  adding replicas. Do not enable unconditional `trustProxy` on an internet-facing API.
- Request logs intentionally omit URL/query/body/header contents. Error monitoring has a
  sanitized seam with request ID and error code. Do not send raw exceptions, email addresses,
  videos, signed URLs, or feature payloads to an external monitoring vendor.

## Retention And Deletion

Access is denied immediately at expiration even if a scheduled sweep has not run. The sweep
ends expired jobs, deletes expired source/annotated files, prunes expired sessions, and
removes unreferenced files older than one day. Individual shot deletion removes results,
predictions, jobs, and video metadata transactionally. Account deletion requires the current
password and cascades through all owned records.

Filesystem deletion is attempted after the ownership transaction. A locked file or crashed
process may delay physical deletion; aged orphans are removed on the next successful sweep.
Monitor failures and disk usage. Private backups need their own documented expiration and
deletion process. This code does not remove data from backups or a manually exported
training dataset, and no legal compliance certification is implied.

## Monitoring And Failure Handling

`GET /api/health` checks the database. Structured API logs contain request IDs and status
codes. Worker logs contain job IDs and sanitized event/error classes. Alert on worker
absence, old queued jobs, expired leases, repeated attempts, failed retention, low disk,
authentication abuse, and database connection saturation. A database outage causes requests
to fail safely and workers to poll again. There is no installed external error-monitoring
account or telemetry exporter; connect the sanitized seam to your selected service.

## Scaling Boundary

The initial deployment uses a shared filesystem, not S3. The API does not issue raw public
video URLs. Moving to multiple hosts requires private object storage with atomic upload
finalization, scoped signing, cleanup reconciliation, and worker download limits. Add a
distributed rate limiter before scaling API replicas. Jobs remain durable in PostgreSQL;
queue depth and measured database load should drive a later broker decision.

## Release Work Still Needed

Representative golf/camera validation, penetration and load testing, production monitoring,
disaster-recovery rehearsal, privacy/terms review, and model/codec licensing review remain
release work. Email verification, password recovery, MFA, billing, and subscriptions are not
implemented. Do not open self-service paid registration before account recovery and customer
support workflows are ready. Docker deployment files are supplied; production hosting,
DNS, TLS certificates, external monitoring, and billing accounts are not provisioned.
