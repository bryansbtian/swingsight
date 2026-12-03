CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at);
CREATE TABLE golf_clubs (id text PRIMARY KEY, name text NOT NULL);
INSERT INTO golf_clubs VALUES
  ('driver', 'Driver'), ('3-wood', '3 Wood'), ('5-wood', '5 Wood'),
  ('hybrid', 'Hybrid'), ('4-iron', '4 Iron'), ('5-iron', '5 Iron'),
  ('6-iron', '6 Iron'), ('7-iron', '7 Iron'), ('8-iron', '8 Iron'),
  ('9-iron', '9 Iron'), ('pitching-wedge', 'Pitching Wedge'),
  ('sand-wedge', 'Sand Wedge'), ('lob-wedge', 'Lob Wedge');
CREATE TABLE practice_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  practice_date date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, practice_date)
);
CREATE TABLE shots (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES practice_sessions(id) ON DELETE CASCADE,
  club_id text NOT NULL REFERENCES golf_clubs(id),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','completed','failed')),
  stage text NOT NULL DEFAULT 'Waiting For Worker',
  error text,
  roi jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shots_user_date ON shots(user_id, created_at DESC);
CREATE TABLE videos (
  shot_id uuid PRIMARY KEY REFERENCES shots(id) ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE,
  annotated_key text,
  bytes bigint NOT NULL CHECK (bytes > 0),
  mime_type text NOT NULL,
  expires_at timestamptz NOT NULL,
  deleted_at timestamptz
);
CREATE TABLE analysis_jobs (
  id uuid PRIMARY KEY,
  shot_id uuid NOT NULL UNIQUE REFERENCES shots(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','done','failed')),
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  leased_until timestamptz,
  lease_token uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analysis_jobs_poll ON analysis_jobs(state, available_at);
CREATE TABLE model_versions (
  version text PRIMARY KEY,
  manifest jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE shot_results (
  shot_id uuid PRIMARY KEY REFERENCES shots(id) ON DELETE CASCADE,
  measurements jsonb NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE predictions (
  shot_id uuid PRIMARY KEY REFERENCES shots(id) ON DELETE CASCADE,
  model_version text NOT NULL REFERENCES model_versions(version),
  carry_yards double precision NOT NULL CHECK (carry_yards > 0),
  interval_lower double precision,
  interval_upper double precision
);
