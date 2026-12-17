-- 요금제와 기존 서비스 연결. 쇼츠 포인트는 글 횟수와 다른 주기로 채운다.
ALTER TABLE services              ADD COLUMN IF NOT EXISTS code TEXT UNIQUE;
ALTER TABLE services              ADD COLUMN IF NOT EXISTS point_period TEXT
  CHECK (point_period IN ('day','week','month','year'));
ALTER TABLE member_service_grants ADD COLUMN IF NOT EXISTS point_period TEXT
  CHECK (point_period IN ('day','week','month','year'));

CREATE TABLE IF NOT EXISTS billing_customers (
  user_id            UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  customer_key       TEXT NOT NULL UNIQUE,
  billing_key_enc    TEXT,
  card_company       TEXT NOT NULL DEFAULT '',
  card_number_masked TEXT NOT NULL DEFAULT '',
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS billing_intents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('subscribe','topup','card_change')),
  plan_code   TEXT,
  amount      INTEGER NOT NULL CHECK (amount >= 0),
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','done','failed','expired')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_code            TEXT NOT NULL CHECK (plan_code IN ('basic','pro')),
  pending_plan_code    TEXT CHECK (pending_plan_code IN ('basic','pro')),
  status               TEXT NOT NULL CHECK (status IN ('active','past_due','canceled','expired')),
  billing_anchor_day   SMALLINT NOT NULL CHECK (billing_anchor_day BETWEEN 1 AND 31),
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end   TIMESTAMPTZ NOT NULL,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  cancel_reason        TEXT NOT NULL DEFAULT '',
  grace_until          TIMESTAMPTZ,
  service_grant_id     UUID REFERENCES member_service_grants(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_one_live_per_user
  ON subscriptions (user_id) WHERE status IN ('active','past_due','canceled');

CREATE TABLE IF NOT EXISTS payments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_id UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
  intent_id       UUID REFERENCES billing_intents(id) ON DELETE SET NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('subscribe','renew','upgrade','topup')),
  plan_code       TEXT,
  period_start    TIMESTAMPTZ,
  order_id        TEXT NOT NULL UNIQUE,
  order_name      TEXT NOT NULL,
  amount          INTEGER NOT NULL CHECK (amount > 0),
  status          TEXT NOT NULL CHECK (status IN ('pending','done','failed','unknown','canceled','partial_canceled')),
  payment_key     TEXT,
  receipt_url     TEXT,
  failure_code    TEXT,
  failure_message TEXT,
  canceled_amount INTEGER NOT NULL DEFAULT 0,
  approved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_renew_per_period
  ON payments (subscription_id, period_start) WHERE kind = 'renew';

CREATE TABLE IF NOT EXISTS member_point_topups (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_id UUID NOT NULL UNIQUE REFERENCES payments(id) ON DELETE CASCADE,
  points     INTEGER NOT NULL CHECK (points > 0),
  remaining  INTEGER NOT NULL CHECK (remaining >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS member_point_topups_user_idx ON member_point_topups (user_id, created_at);

-- Old defaults were guest 10 and member 1000/day. Leave a later admin edit alone.
UPDATE free_use_policy SET create_limit = 5 WHERE id = 1 AND create_limit IN (10, 1000);
UPDATE site_member_defaults
SET period = 'year', create_limit = 5, updated_at = now()
WHERE id = 1 AND create_limit = 1000;
