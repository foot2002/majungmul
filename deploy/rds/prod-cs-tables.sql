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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'majungmul_dev') THEN
    GRANT SELECT, INSERT, UPDATE ON support_inquiries TO majungmul_dev;
  END IF;
END $$;
