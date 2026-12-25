-- 요금제와 기존 서비스 연결. 쇼츠 포인트는 글 횟수와 다른 주기로 채운다.
ALTER TABLE services              ADD COLUMN IF NOT EXISTS code TEXT UNIQUE;
ALTER TABLE services              ADD COLUMN IF NOT EXISTS price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0);
UPDATE services SET price = 27500 WHERE code = 'basic' AND price = 0;
UPDATE services SET price = 49500 WHERE code = 'pro' AND price = 0;
UPDATE services SET price = 9900 WHERE code = 'topup' AND price = 0;
ALTER TABLE services              ADD COLUMN IF NOT EXISTS monthly_post_limit INTEGER NOT NULL DEFAULT 0 CHECK (monthly_post_limit >= 0);
ALTER TABLE services              ADD COLUMN IF NOT EXISTS storage_label TEXT NOT NULL DEFAULT '1GB';
ALTER TABLE services              ADD COLUMN IF NOT EXISTS make_priority TEXT NOT NULL DEFAULT 'normal' CHECK (make_priority IN ('normal','first'));
UPDATE services SET monthly_post_limit = 30, storage_label = '1GB', make_priority = 'normal' WHERE code = 'basic';
UPDATE services SET monthly_post_limit = 60, storage_label = '5GB', make_priority = 'first' WHERE code = 'pro';
UPDATE services SET storage_label = '7일', make_priority = 'normal' WHERE code = 'trial';
ALTER TABLE services              ADD COLUMN IF NOT EXISTS point_period TEXT
  CHECK (point_period IN ('day','week','month','year'));
ALTER TABLE member_service_grants ADD COLUMN IF NOT EXISTS point_period TEXT
  CHECK (point_period IN ('day','week','month','year'));
ALTER TABLE member_service_grants ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ;
ALTER TABLE member_service_grants ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS period_end TIMESTAMPTZ;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_detail JSONB NOT NULL DEFAULT '[]'::jsonb;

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
  kind        TEXT NOT NULL CHECK (kind IN ('subscribe','topup','card_change','once')),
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
  kind            TEXT NOT NULL CHECK (kind IN ('subscribe','renew','upgrade','topup','once')),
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

-- Keep only the pricing-page services. Grants on removed rows go with them.
DELETE FROM services WHERE coalesce(code, '') NOT IN ('trial', 'basic', 'pro', 'topup');
INSERT INTO services (name, description, status, period, create_limit, edit_limit, point_amount, code, point_period, monthly_post_limit, storage_label, make_priority)
VALUES
  ('체험', '', 'active', 'year', 5, 3, 2, 'trial', 'year', 0, '7일', 'normal'),
  ('베이직', '', 'active', 'day', 1, 3, 4, 'basic', 'month', 30, '1GB', 'normal'),
  ('프로', '', 'active', 'day', 2, 3, 12, 'pro', 'month', 60, '5GB', 'first'),
  ('쇼츠 충전', '', 'active', 'month', 0, 0, 5, 'topup', 'month', 0, '1GB', 'normal')
ON CONFLICT (code) DO UPDATE SET
  name = excluded.name,
  status = 'active',
  period = excluded.period,
  create_limit = excluded.create_limit,
  edit_limit = excluded.edit_limit,
  point_amount = excluded.point_amount,
  point_period = excluded.point_period,
  monthly_post_limit = excluded.monthly_post_limit,
  storage_label = excluded.storage_label,
  make_priority = excluded.make_priority,
  updated_at = now();
UPDATE member_service_grants g
SET period = s.period,
    create_limit = s.create_limit,
    edit_limit = s.edit_limit,
    point_amount = s.point_amount,
    point_period = s.point_period,
    status = 'active'
FROM services s
WHERE g.service_id = s.id
  AND s.code = 'trial'
  AND NOT EXISTS (
    SELECT 1 FROM member_service_grants paid
    JOIN services plan ON plan.id = paid.service_id
    WHERE paid.user_id = g.user_id
      AND paid.status = 'active'
      AND plan.code IN ('basic', 'pro')
      AND paid.create_limit > 0
  );
UPDATE member_service_grants g
SET period = s.period,
    create_limit = s.create_limit,
    edit_limit = s.edit_limit,
    point_amount = s.point_amount,
    point_period = s.point_period
FROM services s
WHERE g.service_id = s.id AND s.code IN ('basic', 'pro') AND g.status = 'active';

-- Old defaults were guest 10 and member 1000/day. Leave a later admin edit alone.
UPDATE free_use_policy SET create_limit = 5 WHERE id = 1 AND create_limit IN (10, 1000);
UPDATE site_member_defaults
SET period = 'year', create_limit = 5, updated_at = now()
WHERE id = 1 AND create_limit = 1000;
