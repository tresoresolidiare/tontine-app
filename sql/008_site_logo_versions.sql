-- Migration 008 : logos du site en BYTEA, versions immuables.
-- Chaque import ajoute une nouvelle version ; aucune version precedente n'est ecrasee.
BEGIN;

CREATE TABLE IF NOT EXISTS tontine.site_logo_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name varchar(180) NOT NULL,
  mime_type varchar(32) NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 2097152),
  width integer NOT NULL CHECK (width BETWEEN 1 AND 2048),
  height integer NOT NULL CHECK (height BETWEEN 1 AND 2048),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content bytea NOT NULL,
  uploaded_by uuid NOT NULL REFERENCES tontine.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_logo_versions_content_size CHECK (octet_length(content)=byte_size),
  CONSTRAINT site_logo_versions_pixel_limit CHECK (width::bigint * height::bigint <= 4194304)
);

CREATE INDEX IF NOT EXISTS site_logo_versions_latest_idx
  ON tontine.site_logo_versions(created_at DESC, id DESC);

DROP TRIGGER IF EXISTS site_logo_versions_no_update_delete ON tontine.site_logo_versions;
CREATE TRIGGER site_logo_versions_no_update_delete
  BEFORE UPDATE OR DELETE ON tontine.site_logo_versions
  FOR EACH ROW EXECUTE FUNCTION tontine.reject_ledger_mutation();

DROP TRIGGER IF EXISTS site_logo_versions_no_truncate ON tontine.site_logo_versions;
CREATE TRIGGER site_logo_versions_no_truncate
  BEFORE TRUNCATE ON tontine.site_logo_versions
  FOR EACH STATEMENT EXECUTE FUNCTION tontine.reject_ledger_mutation();

DROP TRIGGER IF EXISTS site_logo_versions_realtime ON tontine.site_logo_versions;
CREATE TRIGGER site_logo_versions_realtime
  AFTER INSERT ON tontine.site_logo_versions
  FOR EACH ROW EXECUTE FUNCTION tontine.notify_realtime_change();

COMMIT;
