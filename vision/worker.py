"""Durable lease queue; CPU work never executes inside an HTTP request."""

import json
import logging
import os
from pathlib import Path
import signal
import threading
import time
import uuid
from multiprocessing import get_context

from dotenv import load_dotenv
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .pipeline import analyze, FootageError

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(message)s")
STOP = threading.Event()
DATABASE_URL = os.environ.get("DATABASE_URL", "")
STORAGE = Path(os.environ.get("STORAGE_DIR", "./storage")).resolve()


def log(event, **fields):
    logging.info(json.dumps({"event": event, **fields}))


def claim():
    with psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=5) as conn:
        # A crashed worker consumes an attempt. Expired leases cannot remain running forever.
        exhausted = conn.execute("""UPDATE analysis_jobs SET state='failed' WHERE state='running'
            AND leased_until<now() AND attempts>=3 RETURNING shot_id""").fetchall()
        for row in exhausted:
            conn.execute(
                "UPDATE shots SET status='failed',stage='Analysis Failed',error=%s WHERE id=%s",
                ("Processing repeatedly timed out. Please retry with a shorter clip.", row["shot_id"]),
            )
        job = conn.execute("""SELECT j.*,v.storage_key,s.roi,s.club_id FROM analysis_jobs j
            JOIN shots s ON s.id=j.shot_id JOIN videos v ON v.shot_id=s.id
            WHERE ((j.state='queued' AND j.available_at<=now()) OR (j.state='running' AND j.leased_until<now()))
            AND j.attempts<3 AND v.deleted_at IS NULL AND v.expires_at>now()
            ORDER BY j.created_at FOR UPDATE OF j SKIP LOCKED LIMIT 1""").fetchone()
        if not job:
            return None
        token = uuid.uuid4()
        conn.execute(
            "UPDATE analysis_jobs SET state='running',attempts=attempts+1,lease_token=%s,leased_until=now()+interval '90 seconds' WHERE id=%s",
            (token, job["id"]),
        )
        conn.execute(
            "UPDATE shots SET status='processing',stage='Decoding Video',error=NULL,updated_at=now() WHERE id=%s",
            (job["shot_id"],),
        )
        job["lease_token"] = token
        return job


def heartbeat(job):
    with psycopg.connect(DATABASE_URL, connect_timeout=5) as conn:
        updated = conn.execute(
            "UPDATE analysis_jobs SET leased_until=now()+interval '90 seconds' WHERE id=%s AND lease_token=%s AND state='running'",
            (job["id"], job["lease_token"]),
        )
        return updated.rowcount == 1


def run_analysis(connection, source, destination, roi, club):
    try:
        result = analyze(
            source,
            destination,
            roi,
            club,
            progress=lambda stage: connection.send(("progress", stage)),
            model_dir=os.environ.get("CARRY_MODEL_DIR") or None,
        )
        connection.send(("ok", result))
    except Exception as error:
        if isinstance(error, FootageError):
            connection.send(("footage", str(error)))
        else:
            connection.send(("error", type(error).__name__))
    finally:
        connection.close()


def complete(job, result, temporary, final):
    with psycopg.connect(DATABASE_URL, connect_timeout=5) as conn:
        # The shot lock coordinates with account/shot deletion and retention.
        shot = conn.execute("SELECT id FROM shots WHERE id=%s FOR UPDATE", (job["shot_id"],)).fetchone()
        lease = conn.execute(
            "SELECT id FROM analysis_jobs WHERE id=%s AND lease_token=%s AND state='running' AND leased_until>now() FOR UPDATE",
            (job["id"], job["lease_token"]),
        ).fetchone()
        if not shot or not lease:
            temporary.unlink(missing_ok=True)
            return
        temporary.replace(final)
        conn.execute(
            "INSERT INTO shot_results(shot_id,measurements,result) VALUES(%s,%s,%s) ON CONFLICT(shot_id) DO UPDATE SET measurements=excluded.measurements,result=excluded.result",
            (job["shot_id"], Jsonb(result["measurements"]), Jsonb(result)),
        )
        prediction = result["prediction"]
        if prediction["status"] == "available":
            manifest = json.loads((Path(os.environ["CARRY_MODEL_DIR"]) / "manifest.json").read_text())
            conn.execute(
                "INSERT INTO model_versions(version,manifest) VALUES(%s,%s) ON CONFLICT DO NOTHING",
                (manifest["version"], Jsonb(manifest)),
            )
            interval = prediction["interval"] or {}
            conn.execute(
                "INSERT INTO predictions(shot_id,model_version,carry_yards,interval_lower,interval_upper) VALUES(%s,%s,%s,%s,%s) ON CONFLICT(shot_id) DO UPDATE SET model_version=excluded.model_version,carry_yards=excluded.carry_yards,interval_lower=excluded.interval_lower,interval_upper=excluded.interval_upper",
                (
                    job["shot_id"],
                    prediction["modelVersion"],
                    prediction["carryYards"],
                    interval.get("lower"),
                    interval.get("upper"),
                ),
            )
        conn.execute("UPDATE videos SET annotated_key=%s WHERE shot_id=%s", (final.name, job["shot_id"]))
        conn.execute(
            "UPDATE shots SET status='completed',stage='Analysis Complete',updated_at=now() WHERE id=%s",
            (job["shot_id"],),
        )
        conn.execute("UPDATE analysis_jobs SET state='done',leased_until=NULL WHERE id=%s", (job["id"],))


def fail(job, terminal, message):
    with psycopg.connect(DATABASE_URL, connect_timeout=5) as conn:
        updated = conn.execute(
            """UPDATE analysis_jobs SET state=CASE WHEN %s OR attempts>=3 THEN 'failed' ELSE 'queued' END,
            available_at=now()+attempts*interval '30 seconds',leased_until=NULL
            WHERE id=%s AND lease_token=%s AND state='running' RETURNING state""",
            (terminal, job["id"], job["lease_token"]),
        ).fetchone()
        if updated:
            status, stage = "queued", "Retry Scheduled"
            if updated[0] == "failed":
                status, stage = "failed", "Analysis Failed"
            conn.execute(
                "UPDATE shots SET status=%s,stage=%s,error=%s,updated_at=now() WHERE id=%s",
                (status, stage, message, job["shot_id"]),
            )


def main():
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: STOP.set())
    STORAGE.mkdir(parents=True, exist_ok=True)
    log("worker_started")
    while not STOP.is_set():
        try:
            job = claim()
            if not job:
                STOP.wait(float(os.environ.get("WORKER_POLL_SECONDS", "2")))
                continue
            shot = str(job["shot_id"])
            source = STORAGE / Path(job["storage_key"]).name
            temporary = STORAGE / f"{shot}-{job['lease_token']}.processing.mp4"
            final = STORAGE / f"{shot}.annotated.mp4"
            # A separate process provides a hard bound even if a native decoder or model hangs.
            context = get_context("spawn")
            receiving, sending = context.Pipe(duplex=False)
            process = context.Process(
                target=run_analysis, args=(sending, source, temporary, job["roi"], job["club_id"])
            )
            started = time.monotonic()
            try:
                process.start()
                sending.close()
                status, result = "progress", None
                while status == "progress":
                    if time.monotonic() - started > 600 or STOP.is_set() or not heartbeat(job):
                        raise RuntimeError("PROCESSING_TIMEOUT")
                    if not receiving.poll(15):
                        if not process.is_alive():
                            raise RuntimeError("PROCESSING_EXITED")
                        continue
                    status, result = receiving.recv()
                    if status == "progress":
                        with psycopg.connect(DATABASE_URL, connect_timeout=5) as conn:
                            conn.execute(
                                "UPDATE shots SET stage=%s,updated_at=now() WHERE id=%s AND status='processing'",
                                (result, job["shot_id"]),
                            )
                if status == "footage":
                    raise FootageError(result)
                if status != "ok":
                    raise RuntimeError(result)
                complete(job, result, temporary, final)
                log("job_completed", jobId=str(job["id"]))
            except Exception as error:
                terminal = isinstance(error, FootageError)
                message = "Processing could not complete. Please retry or contact support."
                if terminal:
                    message = str(error)
                fail(job, terminal, message)
                log("job_failed", jobId=str(job["id"]), code=type(error).__name__)
            finally:
                if process.is_alive():
                    process.terminate()
                process.join(timeout=10)
                if process.is_alive():
                    process.kill()
                    process.join(timeout=5)
                receiving.close()
                sending.close()
                temporary.unlink(missing_ok=True)
        except Exception as error:
            log("worker_error", code=type(error).__name__)
            STOP.wait(5)


if __name__ == "__main__":
    main()
