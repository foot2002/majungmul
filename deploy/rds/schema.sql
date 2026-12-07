-- Majungmul RDS (PostgreSQL) schema
-- Apply from a machine that can reach the RDS endpoint (e.g. EC2):
--   psql "$DATABASE_URL" -f deploy/rds/schema.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS shop_state (
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  state      JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS materials (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT NOT NULL,
  data       JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS materials_user_id_idx ON materials(user_id);

-- Channel login secrets. Ciphertext only (AES-256-GCM). The app never stores the password in clear text.
CREATE TABLE IF NOT EXISTS channel_credentials (
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel         TEXT NOT NULL,
  login_cipher    TEXT NOT NULL,
  password_cipher TEXT NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, channel)
);

-- Per-member new-post permission. Defaults: 1 create / day, 3 edits / post.
-- status: active | inactive. period: day | week | month | year.
CREATE TABLE IF NOT EXISTS member_post_grants (
  user_id      UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  period       TEXT NOT NULL DEFAULT 'day' CHECK (period IN ('day', 'week', 'month', 'year')),
  create_limit INTEGER NOT NULL DEFAULT 1 CHECK (create_limit >= 0),
  edit_limit   INTEGER NOT NULL DEFAULT 3 CHECK (edit_limit >= 0),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS member_post_ledger (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  edit_count INTEGER NOT NULL DEFAULT 0 CHECK (edit_count >= 0),
  PRIMARY KEY (user_id, post_id)
);

CREATE INDEX IF NOT EXISTS member_post_ledger_created_idx
  ON member_post_ledger (user_id, created_at);

-- 업종 사용 여부. status: active(화면에 표시) | inactive(숨김).
-- 화면 문구는 앱에 있고, 여기 상태값만 바꿔 노출을 고릅니다.
CREATE TABLE IF NOT EXISTS industries (
  id         TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO industries (id, sort_order, status) VALUES
  ('restaurant', 1, 'active'),
  ('cafe', 2, 'active'),
  ('academy', 3, 'active'),
  ('beauty', 4, 'active'),
  ('retail', 5, 'active'),
  ('hospital', 6, 'inactive')
ON CONFLICT (id) DO NOTHING;

-- 무료사용. One browser key can create this many posts. Admins change the single row.
CREATE TABLE IF NOT EXISTS free_use_policy (
  id           INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  create_limit INTEGER NOT NULL DEFAULT 10 CHECK (create_limit >= 0),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO free_use_policy (id, create_limit) VALUES (1, 10)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS free_use_ledger (
  browser_key  TEXT PRIMARY KEY,
  create_count INTEGER NOT NULL DEFAULT 0 CHECK (create_count >= 0),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 개발 DB 역할. 역할이 없으면 이 줄은 건너뛴다.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'majungmul_dev') THEN
    GRANT SELECT, UPDATE ON free_use_policy TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE ON free_use_ledger TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON channel_credentials TO majungmul_dev;
  END IF;
END $$;
