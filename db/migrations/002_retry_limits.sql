ALTER TABLE analysis_jobs ADD COLUMN manual_retries integer NOT NULL DEFAULT 0 CHECK (manual_retries BETWEEN 0 AND 3);
