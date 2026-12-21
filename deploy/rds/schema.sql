-- Majungmul RDS (PostgreSQL) schema
-- Apply from a machine that can reach the RDS endpoint (e.g. EC2):
--   psql "$DATABASE_URL" -f deploy/rds/schema.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL DEFAULT '',
  -- 회원 등급. admin(관리자) | member(일반회원).
  grade         TEXT NOT NULL DEFAULT 'member' CHECK (grade IN ('admin', 'member')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  terms_agreed_at TIMESTAMPTZ
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_agreed_at TIMESTAMPTZ;

ALTER TABLE users ADD COLUMN IF NOT EXISTS grade TEXT NOT NULL DEFAULT 'member';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_grade_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_grade_check CHECK (grade IN ('admin', 'member'));
  END IF;
END $$;

-- 회원 상태. active(이용가능) | blocked(이용불가능).
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_account_status_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_account_status_check CHECK (account_status IN ('active', 'blocked'));
  END IF;
END $$;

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

-- Per-member new-post permission. Defaults: no daily 1-post cap, 3 edits / post.
-- status: active | inactive. period: day | week | month | year | none.
CREATE TABLE IF NOT EXISTS member_post_grants (
  user_id      UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  period       TEXT NOT NULL DEFAULT 'day' CHECK (period IN ('day', 'week', 'month', 'year', 'none')),
  create_limit INTEGER NOT NULL DEFAULT 1000 CHECK (create_limit >= 0),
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

ALTER TABLE member_post_ledger ADD COLUMN IF NOT EXISTS grant_source TEXT NOT NULL DEFAULT 'base';
ALTER TABLE member_post_ledger ADD COLUMN IF NOT EXISTS service_grant_id UUID;

-- 새 회원이 받는 기본 글 권한. 관리자 사이트 설정에서 바뀐다.
CREATE TABLE IF NOT EXISTS site_member_defaults (
  id           INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  period       TEXT NOT NULL DEFAULT 'none' CHECK (period IN ('day', 'week', 'month', 'year', 'none')),
  create_limit INTEGER NOT NULL DEFAULT 5 CHECK (create_limit >= 0),
  edit_limit   INTEGER NOT NULL DEFAULT 3 CHECK (edit_limit >= 0),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO site_member_defaults (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 판매할 서비스. 권한은 서비스마다 따로 둔다.
CREATE TABLE IF NOT EXISTS services (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  period       TEXT NOT NULL DEFAULT 'day' CHECK (period IN ('day', 'week', 'month', 'year')),
  create_limit INTEGER NOT NULL DEFAULT 1 CHECK (create_limit >= 0),
  edit_limit   INTEGER NOT NULL DEFAULT 3 CHECK (edit_limit >= 0),
  point_amount INTEGER NOT NULL DEFAULT 0 CHECK (point_amount >= 0),
  price        INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE services ADD COLUMN IF NOT EXISTS price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0);
UPDATE services SET price = 27500 WHERE code = 'basic' AND price = 0;
UPDATE services SET price = 49500 WHERE code = 'pro' AND price = 0;
UPDATE services SET price = 9900 WHERE code = 'topup' AND price = 0;

-- 회원이 구매하거나 관리자가 부여한 서비스 권한. 기본 회원 권한과 따로 센다.
CREATE TABLE IF NOT EXISTS member_service_grants (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_id   UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  period       TEXT NOT NULL CHECK (period IN ('day', 'week', 'month', 'year')),
  create_limit INTEGER NOT NULL CHECK (create_limit >= 0),
  edit_limit   INTEGER NOT NULL CHECK (edit_limit >= 0),
  point_amount INTEGER NOT NULL DEFAULT 0 CHECK (point_amount >= 0),
  granted_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  starts_at    TIMESTAMPTZ,
  ends_at      TIMESTAMPTZ,
  UNIQUE (user_id, service_id)
);

-- 기간 안에 충전된 포인트. 기간이 바뀌면 이전 행은 쓰지 않아 남은 포인트가 사라진다.
CREATE TABLE IF NOT EXISTS member_point_cycles (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_grant_id UUID NOT NULL REFERENCES member_service_grants(id) ON DELETE CASCADE,
  period_start     TIMESTAMPTZ NOT NULL,
  charged          INTEGER NOT NULL DEFAULT 0 CHECK (charged >= 0),
  spent            INTEGER NOT NULL DEFAULT 0 CHECK (spent >= 0),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (service_grant_id, period_start)
);

CREATE INDEX IF NOT EXISTS member_point_cycles_user_idx ON member_point_cycles (user_id);

CREATE INDEX IF NOT EXISTS member_service_grants_user_idx ON member_service_grants (user_id);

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

-- 무료사용 생성 기록. 브라우저 키별 횟수는 그대로 두고, 같은 환경인지 나중에 볼 수 있게 남긴다.
CREATE TABLE IF NOT EXISTS free_use_event (
  id              BIGSERIAL PRIMARY KEY,
  browser_key     TEXT NOT NULL,
  ip              TEXT NOT NULL DEFAULT '',
  user_agent      TEXT NOT NULL DEFAULT '',
  accept_language TEXT NOT NULL DEFAULT '',
  result          TEXT NOT NULL CHECK (result IN ('reserved', 'limited', 'blocked')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS free_use_event_created_idx ON free_use_event (created_at DESC);
CREATE INDEX IF NOT EXISTS free_use_event_ip_idx ON free_use_event (ip, created_at DESC);

-- 관리자가 막은 접속 IP. 이 주소에서는 무료 글 만들기를 거절한다.
CREATE TABLE IF NOT EXISTS free_use_ip_block (
  ip         TEXT PRIMARY KEY,
  note       TEXT NOT NULL DEFAULT '',
  blocked_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 개발 DB 역할. 역할이 없으면 이 줄은 건너뛴다.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'majungmul_dev') THEN
    GRANT SELECT, UPDATE ON free_use_policy TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE ON free_use_ledger TO majungmul_dev;
    GRANT SELECT, INSERT ON free_use_event TO majungmul_dev;
    GRANT USAGE, SELECT ON SEQUENCE free_use_event_id_seq TO majungmul_dev;
    GRANT SELECT, INSERT, DELETE ON free_use_ip_block TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON channel_credentials TO majungmul_dev;
    GRANT SELECT, UPDATE ON site_member_defaults TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON services TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON member_service_grants TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON member_point_cycles TO majungmul_dev;
  END IF;
END $$;
