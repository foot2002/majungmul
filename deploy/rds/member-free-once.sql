-- Member free post sets are a lifetime total of 5. They do not refill each year.
-- This file changes only the default copied onto a new member.
-- It does not update member_post_grants or member_post_ledger, so existing usage stays as it is.
-- Do not run this against production from the app deploy. Apply it by hand when ready.

DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT n.nspname AS schema_name, c.relname AS table_name, con.conname
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('site_member_defaults', 'member_post_grants')
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%period%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%none%'
  LOOP
    EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I', rec.schema_name, rec.table_name, rec.conname);
  END LOOP;
END $$;

ALTER TABLE site_member_defaults
  DROP CONSTRAINT IF EXISTS site_member_defaults_period_check;
ALTER TABLE site_member_defaults
  ADD CONSTRAINT site_member_defaults_period_check
  CHECK (period IN ('day', 'week', 'month', 'year', 'none'));

ALTER TABLE member_post_grants
  DROP CONSTRAINT IF EXISTS member_post_grants_period_check;
ALTER TABLE member_post_grants
  ADD CONSTRAINT member_post_grants_period_check
  CHECK (period IN ('day', 'week', 'month', 'year', 'none'));

UPDATE site_member_defaults
SET period = 'none', create_limit = 5, updated_at = now()
WHERE id = 1
  AND period = 'year'
  AND create_limit = 5;
