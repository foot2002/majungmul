-- Production SQL for customer-support inquiries.
-- Do not run this file against production unless the owner asks.
-- Dev uses the same statements through scripts/migrate-cs-dev.mjs.

CREATE TABLE IF NOT EXISTS support_inquiries (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  guest_id     TEXT,
  category     TEXT NOT NULL CHECK (category IN ('how', 'billing', 'bug', 'account', 'other')),
  body         TEXT NOT NULL,
  reply_email  TEXT NOT NULL,
  attachments  JSONB NOT NULL DEFAULT '[]'::jsonb,
  context      JSONB,
  status       TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'answered')),
  answer_body  TEXT,
  answered_at  TIMESTAMPTZ,
  answered_by  TEXT,
  admin_memo   TEXT,
  helpful      BOOLEAN,
  ip_hash      TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_inquiries_user_idx ON support_inquiries (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_inquiries_guest_idx ON support_inquiries (guest_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_inquiries_ip_idx ON support_inquiries (ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS support_inquiries_status_idx ON support_inquiries (status, created_at DESC);

CREATE TABLE IF NOT EXISTS notices (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category      TEXT NOT NULL CHECK (category IN ('notice', 'update', 'maintenance')),
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  is_important  BOOLEAN NOT NULL DEFAULT false,
  show_from     TIMESTAMPTZ,
  show_until    TIMESTAMPTZ,
  published_at  TIMESTAMPTZ,
  hidden_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notices_published_idx ON notices (published_at DESC);

CREATE TABLE IF NOT EXISTS partner_leads (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company       TEXT NOT NULL,
  contact_name  TEXT NOT NULL,
  phone         TEXT NOT NULL,
  email         TEXT,
  type          TEXT NOT NULL CHECK (type IN ('franchise', 'dealer', 'agency', 'org', 'other')),
  region        TEXT,
  store_count   INTEGER,
  body          TEXT,
  consent_at    TIMESTAMPTZ NOT NULL,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'done')),
  admin_memo    TEXT,
  ip_hash       TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_leads_status_idx ON partner_leads (status, created_at DESC);
CREATE INDEX IF NOT EXISTS partner_leads_ip_idx ON partner_leads (ip_hash, created_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'majungmul_dev') THEN
    GRANT SELECT, INSERT, UPDATE ON support_inquiries TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE ON notices TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE ON partner_leads TO majungmul_dev;
  END IF;
END $$;
