-- Migration 004 — Protection append-only du registre financier
-- Idempotente : ne supprime ni ne réécrit aucune donnée existante.
-- À exécuter sur neondb, schéma tontine.

CREATE OR REPLACE FUNCTION tontine.reject_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % on tontine.% is forbidden; insert a justified adjustment instead',
    TG_OP, TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$$;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'contributions',
    'draws',
    'collections',
    'contribution_adjustments',
    'collection_adjustments',
    'audit_logs'
  ] LOOP
    IF to_regclass(format('tontine.%I', table_name)) IS NULL THEN
      RAISE EXCEPTION 'Required table tontine.% does not exist', table_name;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON tontine.%I', table_name || '_append_only_guard', table_name);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON tontine.%I', table_name || '_append_only_truncate_guard', table_name);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON tontine.%I FOR EACH ROW EXECUTE FUNCTION tontine.reject_ledger_mutation()',
      table_name || '_append_only_guard', table_name
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON tontine.%I FOR EACH STATEMENT EXECUTE FUNCTION tontine.reject_ledger_mutation()',
      table_name || '_append_only_truncate_guard', table_name
    );
  END LOOP;
END;
$$;

-- Indexes de lecture courante ; IF NOT EXISTS rend la migration réexécutable.
CREATE INDEX IF NOT EXISTS memberships_active_group_idx
  ON tontine.memberships(group_id, user_id)
  WHERE suspended_at IS NULL AND archived_at IS NULL;

CREATE INDEX IF NOT EXISTS contributions_member_paid_idx
  ON tontine.contributions(member_id, paid_at DESC);

CREATE INDEX IF NOT EXISTS draws_cycle_order_idx
  ON tontine.draws(cycle_id, draw_number);

CREATE INDEX IF NOT EXISTS collections_collected_at_idx
  ON tontine.collections(collected_at DESC);

CREATE INDEX IF NOT EXISTS cycles_group_status_idx
  ON tontine.cycles(group_id, status, cycle_number DESC);

-- Clé d'idempotence pour éviter de créer deux tirages lors d'un double clic / retry.
CREATE TABLE IF NOT EXISTS tontine.operation_idempotency (
  request_key uuid PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES tontine.users(id),
  action varchar(40) NOT NULL,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS operation_idempotency_created_idx
  ON tontine.operation_idempotency(created_at DESC);
