import os
import uuid
import psycopg
import pytest

from vision import worker


@pytest.fixture
def job(monkeypatch):
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip(
            "Set TEST_DATABASE_URL to a migrated dedicated test database for lease integration tests."
        )
    monkeypatch.setattr(worker, "DATABASE_URL", url)
    user, session, shot, job_id = [uuid.uuid4() for _ in range(4)]
    with psycopg.connect(url, connect_timeout=5) as conn:
        if not conn.info.dbname.endswith("_test"):
            pytest.fail("Queue tests require a database name ending in _test.")
        # Interrupted runs can leave fixture jobs eligible for claim; never touch real account hashes.
        conn.execute(
            "DELETE FROM users WHERE password_hash='test-only-not-a-real-hash' AND name='Queue Test' AND email LIKE 'queue-%@example.com'"
        )
        conn.execute(
            "INSERT INTO users(id,email,name,password_hash) VALUES(%s,%s,'Queue Test','test-only-not-a-real-hash')",
            (user, f"queue-{user}@example.com"),
        )
        conn.execute("INSERT INTO practice_sessions(id,user_id) VALUES(%s,%s)", (session, user))
        conn.execute(
            "INSERT INTO shots(id,user_id,session_id,club_id) VALUES(%s,%s,%s,'7-iron')",
            (shot, user, session),
        )
        conn.execute(
            "INSERT INTO videos(shot_id,storage_key,bytes,mime_type,expires_at) VALUES(%s,%s,100,'video/mp4',now()+interval '1 day')",
            (shot, f"{shot}.source"),
        )
        conn.execute("INSERT INTO analysis_jobs(id,shot_id) VALUES(%s,%s)", (job_id, shot))
    yield {"id": job_id, "shot_id": shot, "url": url}
    with psycopg.connect(url, connect_timeout=5) as conn:
        conn.execute("DELETE FROM users WHERE id=%s", (user,))


def test_job_claim_is_exclusive_and_expired_lease_is_recovered(job):
    first = worker.claim()
    assert first["id"] == job["id"]
    assert worker.claim() is None
    assert worker.heartbeat(first)
    with psycopg.connect(job["url"], connect_timeout=5) as conn:
        conn.execute(
            "UPDATE analysis_jobs SET leased_until=now()-interval '1 minute' WHERE id=%s", (job["id"],)
        )
    second = worker.claim()
    assert second["id"] == first["id"]
    assert second["lease_token"] != first["lease_token"]
    assert not worker.heartbeat(first)
    worker.fail(first, True, "Stale worker")
    with psycopg.connect(job["url"], connect_timeout=5) as conn:
        assert (
            conn.execute("SELECT state FROM analysis_jobs WHERE id=%s", (job["id"],)).fetchone()[0]
            == "running"
        )


def test_transient_failure_retries_but_terminal_failure_stops(job):
    first = worker.claim()
    worker.fail(first, False, "Temporary infrastructure problem")
    with psycopg.connect(job["url"], connect_timeout=5) as conn:
        assert (
            conn.execute("SELECT state FROM analysis_jobs WHERE id=%s", (job["id"],)).fetchone()[0]
            == "queued"
        )
        conn.execute("UPDATE analysis_jobs SET available_at=now() WHERE id=%s", (job["id"],))
    second = worker.claim()
    worker.fail(second, True, "Footage cannot be decoded")
    with psycopg.connect(job["url"], connect_timeout=5) as conn:
        assert (
            conn.execute("SELECT status FROM shots WHERE id=%s", (job["shot_id"],)).fetchone()[0] == "failed"
        )
    assert worker.claim() is None


def test_repeated_crashes_reach_terminal_failure(job):
    worker.claim()
    with psycopg.connect(job["url"], connect_timeout=5) as conn:
        conn.execute(
            "UPDATE analysis_jobs SET attempts=3,leased_until=now()-interval '1 minute' WHERE id=%s",
            (job["id"],),
        )
    assert worker.claim() is None
    with psycopg.connect(job["url"], connect_timeout=5) as conn:
        assert (
            conn.execute("SELECT status FROM shots WHERE id=%s", (job["shot_id"],)).fetchone()[0] == "failed"
        )


def test_deletion_during_processing_cannot_resurrect_results_or_video(job, tmp_path):
    leased = worker.claim()
    with psycopg.connect(job["url"], connect_timeout=5) as conn:
        conn.execute("DELETE FROM shots WHERE id=%s", (job["shot_id"],))
    temporary, final = tmp_path / "temporary.mp4", tmp_path / "final.mp4"
    temporary.write_bytes(b"test-only-artifact")
    worker.complete(leased, {}, temporary, final)
    assert not final.exists()
    assert not temporary.exists()
