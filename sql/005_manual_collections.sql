-- Migration 005: attribution manuelle d'un ramassage, sans faux tirage.
-- À exécuter une seule fois dans Neon / base neondb.
BEGIN;

-- Événement de roulette planifié côté serveur pour synchroniser l'animation.
ALTER TABLE tontine.draws
  ADD COLUMN IF NOT EXISTS animation_started_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS animation_duration_ms integer NOT NULL DEFAULT 6000
    CHECK (animation_duration_ms BETWEEN 1000 AND 15000);

-- Présence éphémère : seule la dernière activité est actualisée, ce n'est pas un registre financier.
CREATE TABLE IF NOT EXISTS tontine.member_presence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL UNIQUE REFERENCES tontine.memberships(id),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS member_presence_last_seen_idx ON tontine.member_presence(last_seen_at DESC);

CREATE TABLE IF NOT EXISTS tontine.manual_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES tontine.groups(id),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  member_id uuid NOT NULL REFERENCES tontine.memberships(id),
  amount bigint NOT NULL CHECK (amount > 0),
  method tontine.payment_method NOT NULL,
  note text,
  validated_by uuid NOT NULL REFERENCES tontine.users(id),
  collected_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT manual_collections_cycle_member_unique UNIQUE (cycle_id, member_id)
);

CREATE TABLE IF NOT EXISTS tontine.manual_collection_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manual_collection_id uuid NOT NULL REFERENCES tontine.manual_collections(id),
  amount_delta bigint NOT NULL CHECK (amount_delta <> 0),
  adjustment tontine.adjustment_type NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 5),
  authorized_by uuid NOT NULL REFERENCES tontine.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION tontine.validate_manual_collection_scope()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cycle_group uuid; membership_group uuid;
BEGIN
  SELECT group_id INTO cycle_group FROM tontine.cycles WHERE id=NEW.cycle_id;
  SELECT group_id INTO membership_group FROM tontine.memberships WHERE id=NEW.member_id;
  IF cycle_group IS NULL OR membership_group IS NULL OR cycle_group <> NEW.group_id OR membership_group <> NEW.group_id THEN
    RAISE EXCEPTION 'MANUAL_COLLECTION_SCOPE_MISMATCH' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS manual_collections_scope_guard ON tontine.manual_collections;
CREATE TRIGGER manual_collections_scope_guard
  BEFORE INSERT ON tontine.manual_collections
  FOR EACH ROW EXECUTE FUNCTION tontine.validate_manual_collection_scope();

-- Registre canonique des bénéficiaires : l'unicité inter-tables est garantie
-- par PostgreSQL, même en cas de deux INSERT concurrents.
CREATE TABLE IF NOT EXISTS tontine.cycle_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  member_id uuid NOT NULL REFERENCES tontine.memberships(id),
  award_source varchar(24) NOT NULL CHECK (award_source IN ('DRAW','MANUAL_COLLECTION')),
  source_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cycle_awards_cycle_member_key UNIQUE (cycle_id,member_id)
);
CREATE INDEX IF NOT EXISTS cycle_awards_cycle_idx ON tontine.cycle_awards(cycle_id,created_at DESC);
INSERT INTO tontine.cycle_awards(cycle_id,member_id,award_source,source_id,created_at)
  SELECT cycle_id,member_id,'DRAW',id,selected_at FROM tontine.draws
  ON CONFLICT (cycle_id,member_id) DO NOTHING;
INSERT INTO tontine.cycle_awards(cycle_id,member_id,award_source,source_id,created_at)
  SELECT cycle_id,member_id,'MANUAL_COLLECTION',id,collected_at FROM tontine.manual_collections
  ON CONFLICT (cycle_id,member_id) DO NOTHING;

CREATE OR REPLACE FUNCTION tontine.register_cycle_award()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE award_kind varchar(24);
BEGIN
  IF TG_TABLE_NAME = 'draws' THEN
    award_kind := 'DRAW';
  ELSE
    award_kind := 'MANUAL_COLLECTION';
  END IF;
  INSERT INTO tontine.cycle_awards(cycle_id,member_id,award_source,source_id)
    VALUES(NEW.cycle_id,NEW.member_id,award_kind,NEW.id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS draws_cycle_award_registry ON tontine.draws;
CREATE TRIGGER draws_cycle_award_registry
  BEFORE INSERT ON tontine.draws
  FOR EACH ROW EXECUTE FUNCTION tontine.register_cycle_award();
DROP TRIGGER IF EXISTS manual_collections_cycle_award_registry ON tontine.manual_collections;
CREATE TRIGGER manual_collections_cycle_award_registry
  BEFORE INSERT ON tontine.manual_collections
  FOR EACH ROW EXECUTE FUNCTION tontine.register_cycle_award();

DROP TRIGGER IF EXISTS cycle_awards_no_update_delete ON tontine.cycle_awards;
CREATE TRIGGER cycle_awards_no_update_delete
  BEFORE UPDATE OR DELETE ON tontine.cycle_awards
  FOR EACH ROW EXECUTE FUNCTION tontine.reject_ledger_mutation();
DROP TRIGGER IF EXISTS cycle_awards_no_truncate ON tontine.cycle_awards;
CREATE TRIGGER cycle_awards_no_truncate
  BEFORE TRUNCATE ON tontine.cycle_awards
  FOR EACH STATEMENT EXECUTE FUNCTION tontine.reject_ledger_mutation();

CREATE INDEX IF NOT EXISTS manual_collections_group_collected_idx
  ON tontine.manual_collections(group_id, collected_at DESC);
CREATE INDEX IF NOT EXISTS manual_collections_cycle_idx
  ON tontine.manual_collections(cycle_id, collected_at DESC);

DROP TRIGGER IF EXISTS manual_collections_no_update_delete ON tontine.manual_collections;
CREATE TRIGGER manual_collections_no_update_delete
  BEFORE UPDATE OR DELETE ON tontine.manual_collections
  FOR EACH ROW EXECUTE FUNCTION tontine.reject_ledger_mutation();
DROP TRIGGER IF EXISTS manual_collections_no_truncate ON tontine.manual_collections;
CREATE TRIGGER manual_collections_no_truncate
  BEFORE TRUNCATE ON tontine.manual_collections
  FOR EACH STATEMENT EXECUTE FUNCTION tontine.reject_ledger_mutation();

DROP TRIGGER IF EXISTS manual_collection_adjustments_no_update_delete ON tontine.manual_collection_adjustments;
CREATE TRIGGER manual_collection_adjustments_no_update_delete
  BEFORE UPDATE OR DELETE ON tontine.manual_collection_adjustments
  FOR EACH ROW EXECUTE FUNCTION tontine.reject_ledger_mutation();
DROP TRIGGER IF EXISTS manual_collection_adjustments_no_truncate ON tontine.manual_collection_adjustments;
CREATE TRIGGER manual_collection_adjustments_no_truncate
  BEFORE TRUNCATE ON tontine.manual_collection_adjustments
  FOR EACH STATEMENT EXECUTE FUNCTION tontine.reject_ledger_mutation();

COMMIT;
