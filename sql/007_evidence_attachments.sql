-- Migration 007 : pièces justificatives financières et journalisation append-only.
-- Stockage PostgreSQL BYTEA : aucun dossier public ni service payant requis.
BEGIN;

CREATE TABLE IF NOT EXISTS tontine.proof_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES tontine.groups(id),
  member_id uuid NOT NULL REFERENCES tontine.memberships(id),
  source_type varchar(24) NOT NULL CHECK (source_type IN ('CONTRIBUTION','COLLECTION','MANUAL_COLLECTION')),
  source_id uuid NOT NULL,
  file_name varchar(180) NOT NULL,
  mime_type varchar(32) NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content bytea NOT NULL,
  uploaded_by uuid NOT NULL REFERENCES tontine.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proof_attachments_content_size CHECK (octet_length(content)=byte_size)
);
CREATE INDEX IF NOT EXISTS proof_attachments_member_source_idx
  ON tontine.proof_attachments(member_id,source_type,source_id,created_at DESC);
CREATE INDEX IF NOT EXISTS proof_attachments_group_created_idx
  ON tontine.proof_attachments(group_id,created_at DESC);

CREATE OR REPLACE FUNCTION tontine.validate_proof_attachment_source()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE src_member uuid; src_group uuid;
BEGIN
  IF NEW.source_type='CONTRIBUTION' THEN
    SELECT member_id,group_id INTO src_member,src_group FROM tontine.contributions WHERE id=NEW.source_id;
  ELSIF NEW.source_type='MANUAL_COLLECTION' THEN
    SELECT member_id,group_id INTO src_member,src_group FROM tontine.manual_collections WHERE id=NEW.source_id;
  ELSIF NEW.source_type='COLLECTION' THEN
    SELECT d.member_id,cy.group_id INTO src_member,src_group
      FROM tontine.collections c JOIN tontine.draws d ON d.id=c.draw_id
      JOIN tontine.cycles cy ON cy.id=d.cycle_id WHERE c.id=NEW.source_id;
  END IF;
  IF src_member IS NULL OR src_group IS NULL OR src_member<>NEW.member_id OR src_group<>NEW.group_id THEN
    RAISE EXCEPTION 'PROOF_SOURCE_SCOPE_MISMATCH' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS proof_attachments_source_guard ON tontine.proof_attachments;
CREATE TRIGGER proof_attachments_source_guard BEFORE INSERT ON tontine.proof_attachments
  FOR EACH ROW EXECUTE FUNCTION tontine.validate_proof_attachment_source();
DROP TRIGGER IF EXISTS proof_attachments_no_update_delete ON tontine.proof_attachments;
CREATE TRIGGER proof_attachments_no_update_delete BEFORE UPDATE OR DELETE ON tontine.proof_attachments
  FOR EACH ROW EXECUTE FUNCTION tontine.reject_ledger_mutation();
DROP TRIGGER IF EXISTS proof_attachments_no_truncate ON tontine.proof_attachments;
CREATE TRIGGER proof_attachments_no_truncate BEFORE TRUNCATE ON tontine.proof_attachments
  FOR EACH STATEMENT EXECUTE FUNCTION tontine.reject_ledger_mutation();
DROP TRIGGER IF EXISTS proof_attachments_realtime ON tontine.proof_attachments;
CREATE TRIGGER proof_attachments_realtime AFTER INSERT ON tontine.proof_attachments
  FOR EACH ROW EXECUTE FUNCTION tontine.notify_realtime_change();

COMMIT;
