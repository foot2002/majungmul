-- Production only. Do not run this file from the dev deploy.
-- Existing members stay empty. New signups write the timestamp in the app.
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_agreed_at TIMESTAMPTZ;
