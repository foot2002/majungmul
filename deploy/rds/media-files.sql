-- Additive migration. Run against each environment's DB before enabling S3.
BEGIN;
CREATE TABLE IF NOT EXISTS media_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id TEXT NOT NULL,
  request_id UUID NOT NULL,
  storage_env TEXT NOT NULL CHECK (storage_env IN ('dev', 'prod')),
  bucket TEXT NOT NULL,
  object_key TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('original', 'video', 'thumbnail')),
  content_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 104857600),
  sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed', 'deleting')),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, request_id),
  UNIQUE (bucket, object_key),
  FOREIGN KEY (user_id, material_id) REFERENCES materials(user_id, id)
    DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS media_files_owner_date_idx ON media_files(user_id, storage_env, created_at DESC, id);
CREATE INDEX IF NOT EXISTS media_files_material_idx ON media_files(user_id, material_id);
-- Browser cursors preserve millisecond precision; avoid skipping same-millisecond files.
ALTER TABLE media_files ALTER COLUMN created_at TYPE TIMESTAMPTZ(3);
COMMIT;
