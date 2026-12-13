-- Migration 006: notifications PostgreSQL pour SSE.
-- Compatible avec les migrations 001-005 ; aucun UPDATE/DELETE du registre financier.
BEGIN;

CREATE TABLE IF NOT EXISTS tontine.membership_share_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES tontine.memberships(id),
  share_count integer NOT NULL CHECK (share_count BETWEEN 1 AND 100),
  effective_from date NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 5),
  created_by uuid NOT NULL REFERENCES tontine.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT membership_share_history_member_date_unique UNIQUE (membership_id, effective_from)
);
CREATE INDEX IF NOT EXISTS membership_share_history_lookup_idx
  ON tontine.membership_share_history(membership_id, effective_from DESC);
DROP TRIGGER IF EXISTS membership_share_history_no_update_delete ON tontine.membership_share_history;
CREATE TRIGGER membership_share_history_no_update_delete
  BEFORE UPDATE OR DELETE ON tontine.membership_share_history
  FOR EACH ROW EXECUTE FUNCTION tontine.reject_ledger_mutation();
DROP TRIGGER IF EXISTS membership_share_history_no_truncate ON tontine.membership_share_history;
CREATE TRIGGER membership_share_history_no_truncate
  BEFORE TRUNCATE ON tontine.membership_share_history
  FOR EACH STATEMENT EXECUTE FUNCTION tontine.reject_ledger_mutation();

CREATE OR REPLACE FUNCTION tontine.notify_realtime_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  payload jsonb;
BEGIN
  payload := jsonb_build_object(
    'table', TG_TABLE_NAME,
    'operation', TG_OP,
    'at', clock_timestamp()
  );
  PERFORM pg_notify('tontine_changes', payload::text);
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  table_name text;
  table_names text[] := ARRAY[
    'contributions',
    'contribution_adjustments',
    'contribution_rates',
    'distribution_rates',
    'cycles',
    'draws',
    'collections',
    'collection_adjustments',
    'manual_collections',
    'manual_collection_adjustments',
    'member_presence',
    'membership_share_history',
    'memberships',
    'users',
    'site_settings'
  ];
BEGIN
  FOREACH table_name IN ARRAY table_names LOOP
    IF to_regclass('tontine.' || table_name) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS realtime_notify_change ON tontine.%I', table_name);
      EXECUTE format(
        'CREATE TRIGGER realtime_notify_change AFTER INSERT OR UPDATE OR DELETE ON tontine.%I FOR EACH ROW EXECUTE FUNCTION tontine.notify_realtime_change()',
        table_name
      );
    END IF;
  END LOOP;
END;
$$;

COMMIT;
