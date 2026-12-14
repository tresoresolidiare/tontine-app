-- Migration 009: parts individualisées, cycles tarifés, caisse réelle et sorties.
-- Migration additive : ne modifie/supprime aucun mouvement historique.
BEGIN;

ALTER TABLE tontine.membership_share_history DROP CONSTRAINT IF EXISTS membership_share_history_share_count_check;
ALTER TABLE tontine.membership_share_history ADD CONSTRAINT membership_share_history_share_count_range CHECK(share_count BETWEEN 0 AND 100);
ALTER TABLE tontine.membership_share_history DROP CONSTRAINT IF EXISTS membership_share_history_member_date_unique;

ALTER TABLE tontine.cycles
  ADD COLUMN IF NOT EXISTS daily_contribution_per_share bigint,
  ADD COLUMN IF NOT EXISTS reference_target_per_share bigint NOT NULL DEFAULT 51000,
  ADD COLUMN IF NOT EXISTS configuration_locked_at timestamptz;
ALTER TABLE tontine.cycles
  ADD CONSTRAINT cycles_daily_contribution_positive CHECK
    (daily_contribution_per_share IS NULL OR daily_contribution_per_share > 0);
ALTER TABLE tontine.cycles
  ADD CONSTRAINT cycles_reference_target_positive CHECK (reference_target_per_share > 0);

-- Les changements de parts ne peuvent jamais réécrire une période passée.
CREATE OR REPLACE FUNCTION tontine.prevent_backdated_share_history()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.effective_from<CURRENT_DATE THEN RAISE EXCEPTION 'SHARE_HISTORY_CANNOT_BE_BACKDATED'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS membership_share_history_no_backdate ON tontine.membership_share_history;
CREATE TRIGGER membership_share_history_no_backdate BEFORE INSERT ON tontine.membership_share_history
FOR EACH ROW EXECUTE FUNCTION tontine.prevent_backdated_share_history();

-- Une identité durable par part (numéro ordinal stable dans l'appartenance).
CREATE TABLE IF NOT EXISTS tontine.membership_share_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES tontine.memberships(id),
  unit_number integer NOT NULL CHECK (unit_number BETWEEN 1 AND 100000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES tontine.users(id),
  CONSTRAINT membership_share_units_membership_number_key UNIQUE(membership_id,unit_number)
);
CREATE INDEX IF NOT EXISTS membership_share_units_membership_idx
  ON tontine.membership_share_units(membership_id,unit_number);

CREATE TABLE IF NOT EXISTS tontine.membership_share_unit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_unit_id uuid NOT NULL REFERENCES tontine.membership_share_units(id),
  event_type varchar(16) NOT NULL CHECK(event_type IN ('CLOSED')),
  reason text NOT NULL CHECK(length(btrim(reason))>=5),
  created_by uuid NOT NULL REFERENCES tontine.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS membership_share_unit_closed_once_idx ON tontine.membership_share_unit_events(share_unit_id) WHERE event_type='CLOSED';

-- Snapshot d'une part au démarrage : les arrivées et parts ajoutées après restent hors cycle.
CREATE TABLE IF NOT EXISTS tontine.cycle_share_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  membership_id uuid NOT NULL REFERENCES tontine.memberships(id),
  share_unit_id uuid NOT NULL REFERENCES tontine.membership_share_units(id),
  member_id uuid NOT NULL REFERENCES tontine.memberships(id),
  unit_number integer NOT NULL CHECK (unit_number BETWEEN 1 AND 100000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cycle_share_slots_cycle_unit_key UNIQUE(cycle_id,share_unit_id),
  CONSTRAINT cycle_share_slots_cycle_member_unit_key UNIQUE(cycle_id,membership_id,unit_number)
);
CREATE INDEX IF NOT EXISTS cycle_share_slots_cycle_idx ON tontine.cycle_share_slots(cycle_id,membership_id);

CREATE TABLE IF NOT EXISTS tontine.cycle_share_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  slot_id uuid NOT NULL REFERENCES tontine.cycle_share_slots(id),
  award_source varchar(16) NOT NULL CHECK(award_source IN ('DRAW','MANUAL')),
  source_id uuid NOT NULL,
  awarded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cycle_share_awards_slot_key UNIQUE(slot_id),
  CONSTRAINT cycle_share_awards_source_key UNIQUE(award_source,source_id)
);
CREATE INDEX IF NOT EXISTS cycle_share_awards_cycle_idx ON tontine.cycle_share_awards(cycle_id,awarded_at DESC);

CREATE TABLE IF NOT EXISTS tontine.cycle_share_draws (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  slot_id uuid NOT NULL REFERENCES tontine.cycle_share_slots(id),
  draw_number integer NOT NULL CHECK(draw_number > 0),
  request_key uuid NOT NULL UNIQUE,
  random_proof text NOT NULL CHECK(length(random_proof)>=32),
  selected_at timestamptz NOT NULL DEFAULT now(),
  animation_started_at timestamptz NOT NULL DEFAULT now()+interval '3 seconds',
  animation_duration_ms integer NOT NULL DEFAULT 6000 CHECK(animation_duration_ms BETWEEN 1000 AND 15000),
  created_by uuid NOT NULL REFERENCES tontine.users(id),
  CONSTRAINT cycle_share_draws_cycle_number_key UNIQUE(cycle_id,draw_number),
  CONSTRAINT cycle_share_draws_slot_key UNIQUE(slot_id)
);
CREATE TABLE IF NOT EXISTS tontine.cycle_share_manual_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  slot_id uuid NOT NULL REFERENCES tontine.cycle_share_slots(id),
  note text,
  validated_by uuid NOT NULL REFERENCES tontine.users(id),
  awarded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cycle_share_manual_awards_slot_key UNIQUE(slot_id)
);

-- Chaque cotisation réellement reçue est affectée à une ou plusieurs parts.
CREATE TABLE IF NOT EXISTS tontine.cycle_share_contribution_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contribution_id uuid NOT NULL REFERENCES tontine.contributions(id),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  slot_id uuid NOT NULL REFERENCES tontine.cycle_share_slots(id),
  amount bigint NOT NULL CHECK(amount > 0),
  allocated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cycle_share_contribution_allocations_source_slot_key UNIQUE(contribution_id,slot_id)
);
CREATE INDEX IF NOT EXISTS cycle_share_allocations_cycle_idx ON tontine.cycle_share_contribution_allocations(cycle_id,allocated_at DESC);

CREATE TABLE IF NOT EXISTS tontine.cycle_share_allocation_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_id uuid NOT NULL REFERENCES tontine.cycle_share_contribution_allocations(id),
  amount_delta bigint NOT NULL CHECK(amount_delta<>0),
  reason text NOT NULL CHECK(length(btrim(reason))>=5),
  created_by uuid NOT NULL REFERENCES tontine.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cycle_share_allocation_adjustments_source_idx ON tontine.cycle_share_allocation_adjustments(allocation_id,created_at);

-- Débours réellement enregistrés. Le total ne peut dépasser la caisse allouée disponible.
CREATE TABLE IF NOT EXISTS tontine.cycle_share_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  slot_id uuid NOT NULL REFERENCES tontine.cycle_share_slots(id),
  award_id uuid NOT NULL REFERENCES tontine.cycle_share_awards(id),
  amount bigint NOT NULL CHECK(amount > 0),
  method tontine.payment_method NOT NULL,
  note text,
  validated_by uuid NOT NULL REFERENCES tontine.users(id),
  paid_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cycle_share_payouts_award_key UNIQUE(award_id)
);

CREATE TABLE IF NOT EXISTS tontine.cycle_share_payout_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id uuid NOT NULL REFERENCES tontine.cycle_share_payouts(id),
  amount_delta bigint NOT NULL CHECK(amount_delta<>0),
  reason text NOT NULL CHECK(length(btrim(reason))>=5),
  created_by uuid NOT NULL REFERENCES tontine.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cycle_share_payout_adjustments_source_idx ON tontine.cycle_share_payout_adjustments(payout_id,created_at);

-- Les sorties et remboursements sont des événements append-only, jamais des suppressions.
CREATE TABLE IF NOT EXISTS tontine.cycle_share_exit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  slot_id uuid NOT NULL REFERENCES tontine.cycle_share_slots(id),
  event_type varchar(24) NOT NULL CHECK(event_type IN ('EXIT_REQUESTED','REFUND_DUE','REFUND_PAID','EXIT_AFTER_PAYOUT','AWARD_CANCELLED')),
  amount bigint NOT NULL DEFAULT 0 CHECK(amount>=0),
  method tontine.payment_method,
  reason text NOT NULL CHECK(length(btrim(reason))>=5),
  reference_event_id uuid REFERENCES tontine.cycle_share_exit_events(id),
  award_id uuid REFERENCES tontine.cycle_share_awards(id),
  recorded_by uuid NOT NULL REFERENCES tontine.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cycle_share_exit_slot_idx ON tontine.cycle_share_exit_events(slot_id,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS cycle_share_exit_one_request_idx ON tontine.cycle_share_exit_events(slot_id)
  WHERE event_type='EXIT_REQUESTED';
CREATE UNIQUE INDEX IF NOT EXISTS cycle_share_refund_due_once_idx ON tontine.cycle_share_exit_events(reference_event_id)
  WHERE event_type='REFUND_DUE';
CREATE UNIQUE INDEX IF NOT EXISTS cycle_share_award_cancel_once_idx ON tontine.cycle_share_exit_events(award_id)
  WHERE event_type='AWARD_CANCELLED';

CREATE TABLE IF NOT EXISTS tontine.cycle_share_transfer_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id uuid NOT NULL REFERENCES tontine.cycles(id),
  slot_id uuid NOT NULL REFERENCES tontine.cycle_share_slots(id),
  from_membership_id uuid NOT NULL REFERENCES tontine.memberships(id),
  to_membership_id uuid NOT NULL REFERENCES tontine.memberships(id),
  outstanding_amount bigint NOT NULL CHECK(outstanding_amount>=0),
  reason text NOT NULL CHECK(length(btrim(reason))>=5),
  approved_by uuid NOT NULL REFERENCES tontine.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(from_membership_id<>to_membership_id)
);
CREATE INDEX IF NOT EXISTS cycle_share_transfer_slot_idx ON tontine.cycle_share_transfer_events(slot_id,created_at);

CREATE TABLE IF NOT EXISTS tontine.membership_cycle_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES tontine.memberships(id),
  requested_share_count integer NOT NULL CHECK(requested_share_count BETWEEN 0 AND 100),
  queued_at timestamptz NOT NULL DEFAULT now(),
  target_cycle_id uuid REFERENCES tontine.cycles(id),
  reason varchar(32) NOT NULL CHECK(reason IN ('NEW_REGISTRATION','SHARES_CHANGED')),
  created_by uuid REFERENCES tontine.users(id)
);
CREATE INDEX IF NOT EXISTS membership_cycle_waitlist_queue_idx ON tontine.membership_cycle_waitlist(queued_at);

-- Initialise les identités des parts à partir de l'historique existant.
INSERT INTO tontine.membership_share_units(membership_id,unit_number)
SELECT m.id, gs.unit_number
FROM tontine.memberships m
LEFT JOIN LATERAL (
  SELECT share_count FROM tontine.membership_share_history h
   WHERE h.membership_id=m.id AND h.effective_from<=CURRENT_DATE
   ORDER BY h.effective_from DESC,h.created_at DESC LIMIT 1
) sh ON true
CROSS JOIN LATERAL generate_series(1,COALESCE(sh.share_count,1)) AS gs(unit_number)
ON CONFLICT(membership_id,unit_number) DO NOTHING;

-- Les cycles déjà ouverts reçoivent une photographie de parts. Le tarif est repris
-- uniquement d'un tarif journalier existant ; sinon il reste NULL et aucun calcul
-- n'est autorisé avant configuration explicite par l'administrateur.
UPDATE tontine.cycles c
SET daily_contribution_per_share = COALESCE(c.daily_contribution_per_share,(
  SELECT r.amount FROM tontine.contribution_rates r
   WHERE r.group_id=c.group_id AND r.frequency='DAY' AND r.effective_from<=CURRENT_DATE
     AND (r.effective_to IS NULL OR r.effective_to>=CURRENT_DATE)
   ORDER BY r.effective_from DESC LIMIT 1
))
WHERE c.status='OPEN' AND c.daily_contribution_per_share IS NULL;

INSERT INTO tontine.cycle_share_slots(cycle_id,membership_id,share_unit_id,member_id,unit_number)
SELECT c.id,m.id,u.id,m.id,u.unit_number
FROM tontine.cycles c
JOIN tontine.memberships m ON m.group_id=c.group_id
JOIN tontine.users usr ON usr.id=m.user_id
JOIN tontine.membership_share_units u ON u.membership_id=m.id
LEFT JOIN LATERAL (
 SELECT share_count FROM tontine.membership_share_history h
 WHERE h.membership_id=m.id AND h.effective_from<=CURRENT_DATE
 ORDER BY h.effective_from DESC,h.created_at DESC LIMIT 1
) sh ON true
WHERE c.status='OPEN' AND m.suspended_at IS NULL AND m.archived_at IS NULL
  AND usr.status='ACTIVE' AND usr.role='MEMBER'
  AND u.unit_number<=COALESCE(sh.share_count,1)
ON CONFLICT(cycle_id,share_unit_id) DO NOTHING;

-- Préserve les bénéficiaires déjà enregistrés dans les anciens registres :
-- leur premier tour historique est rattaché à la première part du snapshot.
INSERT INTO tontine.cycle_share_awards(cycle_id,slot_id,award_source,source_id,awarded_at)
SELECT d.cycle_id,s.id,'DRAW',d.id,d.selected_at
FROM tontine.draws d JOIN tontine.cycle_share_slots s
 ON s.cycle_id=d.cycle_id AND s.membership_id=d.member_id AND s.unit_number=1
ON CONFLICT DO NOTHING;
INSERT INTO tontine.cycle_share_awards(cycle_id,slot_id,award_source,source_id,awarded_at)
SELECT mc.cycle_id,s.id,'MANUAL',mc.id,mc.collected_at
FROM tontine.manual_collections mc JOIN tontine.cycle_share_slots s
 ON s.cycle_id=mc.cycle_id AND s.membership_id=mc.member_id AND s.unit_number=1
ON CONFLICT DO NOTHING;

-- Les anciens ramassages réellement enregistrés sont repris comme paiements historiques.
INSERT INTO tontine.cycle_share_payouts(cycle_id,slot_id,award_id,amount,method,note,validated_by,paid_at)
SELECT d.cycle_id,ca.slot_id,ca.id,
       col.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.collection_adjustments x WHERE x.collection_id=col.id),0),
       col.method,col.note,col.validated_by,col.collected_at
FROM tontine.collections col JOIN tontine.draws d ON d.id=col.draw_id
JOIN tontine.cycle_share_awards ca ON ca.award_source='DRAW' AND ca.source_id=d.id
WHERE col.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.collection_adjustments x WHERE x.collection_id=col.id),0)>0
ON CONFLICT(award_id) DO NOTHING;
INSERT INTO tontine.cycle_share_payouts(cycle_id,slot_id,award_id,amount,method,note,validated_by,paid_at)
SELECT mc.cycle_id,ca.slot_id,ca.id,
       mc.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.manual_collection_adjustments x WHERE x.manual_collection_id=mc.id),0),
       mc.method,mc.note,mc.validated_by,mc.collected_at
FROM tontine.manual_collections mc
JOIN tontine.cycle_share_awards ca ON ca.award_source='MANUAL' AND ca.source_id=mc.id
WHERE mc.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.manual_collection_adjustments x WHERE x.manual_collection_id=mc.id),0)>0
ON CONFLICT(award_id) DO NOTHING;

UPDATE tontine.cycles SET configuration_locked_at=now()
WHERE daily_contribution_per_share IS NOT NULL AND configuration_locked_at IS NULL;

-- Immutabilité des journaux 009. Les tables de configuration/attente ne sont pas
-- des journaux financiers ; les mouvements restent strictement append-only.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['membership_share_units','membership_share_unit_events','cycle_share_slots','cycle_share_awards','cycle_share_draws',
  'cycle_share_manual_awards','cycle_share_contribution_allocations','cycle_share_allocation_adjustments','cycle_share_payouts','cycle_share_payout_adjustments',
  'cycle_share_exit_events','cycle_share_transfer_events'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS %I_no_update_delete ON tontine.%I',t,t);
  EXECUTE format('CREATE TRIGGER %I_no_update_delete BEFORE UPDATE OR DELETE ON tontine.%I FOR EACH ROW EXECUTE FUNCTION tontine.reject_ledger_mutation()',t,t);
  EXECUTE format('DROP TRIGGER IF EXISTS %I_no_truncate ON tontine.%I',t,t);
  EXECUTE format('CREATE TRIGGER %I_no_truncate BEFORE TRUNCATE ON tontine.%I FOR EACH STATEMENT EXECUTE FUNCTION tontine.reject_ledger_mutation()',t,t);
 END LOOP;
END $$;

-- Notification SSE sur les nouveaux registres.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['cycle_share_slots','cycle_share_awards','cycle_share_draws','cycle_share_manual_awards',
  'cycle_share_contribution_allocations','cycle_share_allocation_adjustments','cycle_share_payouts','cycle_share_payout_adjustments','cycle_share_exit_events','cycle_share_transfer_events','membership_share_unit_events','membership_cycle_waitlist'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS realtime_notify_change ON tontine.%I',t);
  EXECUTE format('CREATE TRIGGER realtime_notify_change AFTER INSERT ON tontine.%I FOR EACH ROW EXECUTE FUNCTION tontine.notify_realtime_change()',t);
 END LOOP;
END $$;


-- Une fois le tarif d’un cycle verrouillé, aucune modification rétroactive n’est possible.
CREATE OR REPLACE FUNCTION tontine.protect_cycle_share_tariff()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.configuration_locked_at IS NOT NULL AND
     (NEW.daily_contribution_per_share IS DISTINCT FROM OLD.daily_contribution_per_share OR
      NEW.reference_target_per_share IS DISTINCT FROM OLD.reference_target_per_share OR
      NEW.configuration_locked_at IS DISTINCT FROM OLD.configuration_locked_at) THEN
    RAISE EXCEPTION 'CYCLE_TARIFF_LOCKED';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycles_share_tariff_guard ON tontine.cycles;
CREATE TRIGGER cycles_share_tariff_guard BEFORE UPDATE OF daily_contribution_per_share,reference_target_per_share,configuration_locked_at ON tontine.cycles
FOR EACH ROW EXECUTE FUNCTION tontine.protect_cycle_share_tariff();

-- Contraintes métier en base : les contrôles API ne sont pas la seule barrière.
CREATE OR REPLACE FUNCTION tontine.validate_cycle_share_allocation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cycle_start date; cycle_status text; contribution_member uuid; contribution_date date;
  contribution_net bigint; already_allocated bigint; current_holder uuid; exiting boolean;
BEGIN
  SELECT started_at::date,status INTO cycle_start,cycle_status FROM tontine.cycles WHERE id=NEW.cycle_id FOR UPDATE;
  IF cycle_start IS NULL OR cycle_status<>'OPEN' THEN RAISE EXCEPTION 'ALLOCATION_CYCLE_NOT_OPEN'; END IF;
  SELECT c.member_id,c.payment_date,(c.amount+COALESCE((SELECT sum(a.amount_delta) FROM tontine.contribution_adjustments a WHERE a.contribution_id=c.id),0))
    INTO contribution_member,contribution_date,contribution_net FROM tontine.contributions c WHERE c.id=NEW.contribution_id FOR UPDATE;
  IF contribution_member IS NULL OR contribution_date<cycle_start THEN RAISE EXCEPTION 'ALLOCATION_CONTRIBUTION_OUTSIDE_CYCLE'; END IF;
  SELECT COALESCE((SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id ORDER BY t.created_at DESC LIMIT 1),s.membership_id)
    INTO current_holder FROM tontine.cycle_share_slots s WHERE s.id=NEW.slot_id AND s.cycle_id=NEW.cycle_id FOR UPDATE;
  IF current_holder IS NULL OR current_holder<>contribution_member THEN RAISE EXCEPTION 'ALLOCATION_MEMBER_MISMATCH'; END IF;
  SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0) INTO already_allocated FROM tontine.cycle_share_contribution_allocations a WHERE a.contribution_id=NEW.contribution_id;
  IF already_allocated+NEW.amount>contribution_net THEN RAISE EXCEPTION 'ALLOCATION_EXCEEDS_NET_CONTRIBUTION'; END IF;
  SELECT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=NEW.slot_id AND e.event_type='EXIT_REQUESTED') INTO exiting;
  IF exiting THEN RAISE EXCEPTION 'ALLOCATION_SLOT_EXITING'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycle_share_allocation_guard ON tontine.cycle_share_contribution_allocations;
CREATE TRIGGER cycle_share_allocation_guard BEFORE INSERT ON tontine.cycle_share_contribution_allocations
FOR EACH ROW EXECUTE FUNCTION tontine.validate_cycle_share_allocation();

CREATE OR REPLACE FUNCTION tontine.validate_cycle_share_draw()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cycle_status text; tariff bigint; slot_ok boolean;
BEGIN
  SELECT status,daily_contribution_per_share INTO cycle_status,tariff FROM tontine.cycles WHERE id=NEW.cycle_id FOR UPDATE;
  IF cycle_status<>'OPEN' OR tariff IS NULL THEN RAISE EXCEPTION 'SHARE_DRAW_CYCLE_NOT_READY'; END IF;
  SELECT EXISTS(SELECT 1 FROM tontine.cycle_share_slots s JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id
    WHERE s.id=NEW.slot_id AND s.cycle_id=NEW.cycle_id AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE'
      AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id)
      AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type IN ('EXIT_REQUESTED','EXIT_AFTER_PAYOUT')))
    INTO slot_ok;
  IF NOT slot_ok THEN RAISE EXCEPTION 'SHARE_DRAW_SLOT_NOT_ELIGIBLE'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycle_share_draw_guard ON tontine.cycle_share_draws;
CREATE TRIGGER cycle_share_draw_guard BEFORE INSERT ON tontine.cycle_share_draws
FOR EACH ROW EXECUTE FUNCTION tontine.validate_cycle_share_draw();

CREATE OR REPLACE FUNCTION tontine.validate_cycle_share_manual_award()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cycle_status text; slot_ok boolean;
BEGIN
  SELECT status INTO cycle_status FROM tontine.cycles WHERE id=NEW.cycle_id FOR UPDATE;
  IF cycle_status<>'OPEN' THEN RAISE EXCEPTION 'MANUAL_SHARE_CYCLE_NOT_OPEN'; END IF;
  SELECT EXISTS(SELECT 1 FROM tontine.cycle_share_slots s JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id
    WHERE s.id=NEW.slot_id AND s.cycle_id=NEW.cycle_id AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE'
      AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id)
      AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type IN ('EXIT_REQUESTED','EXIT_AFTER_PAYOUT')))
    INTO slot_ok;
  IF NOT slot_ok THEN RAISE EXCEPTION 'MANUAL_SHARE_SLOT_NOT_ELIGIBLE'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycle_share_manual_award_guard ON tontine.cycle_share_manual_awards;
CREATE TRIGGER cycle_share_manual_award_guard BEFORE INSERT ON tontine.cycle_share_manual_awards
FOR EACH ROW EXECUTE FUNCTION tontine.validate_cycle_share_manual_award();

CREATE OR REPLACE FUNCTION tontine.validate_cycle_share_award()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source_cycle uuid; source_slot uuid;
BEGIN
  IF NEW.award_source='DRAW' THEN
    SELECT cycle_id,slot_id INTO source_cycle,source_slot FROM tontine.cycle_share_draws WHERE id=NEW.source_id;
  ELSE
    SELECT cycle_id,slot_id INTO source_cycle,source_slot FROM tontine.cycle_share_manual_awards WHERE id=NEW.source_id;
  END IF;
  IF source_cycle IS NULL OR source_cycle<>NEW.cycle_id OR source_slot<>NEW.slot_id THEN
    RAISE EXCEPTION 'SHARE_AWARD_SOURCE_MISMATCH';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycle_share_award_guard ON tontine.cycle_share_awards;
CREATE TRIGGER cycle_share_award_guard BEFORE INSERT ON tontine.cycle_share_awards
FOR EACH ROW EXECUTE FUNCTION tontine.validate_cycle_share_award();

CREATE OR REPLACE FUNCTION tontine.validate_cycle_share_payout()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE received bigint; paid bigint; refunds_paid bigint; refunds_reserved bigint; award_cycle uuid; award_slot uuid; available bigint;
BEGIN
  SELECT cycle_id,slot_id INTO award_cycle,award_slot FROM tontine.cycle_share_awards WHERE id=NEW.award_id;
  IF award_cycle IS NULL OR award_cycle<>NEW.cycle_id OR award_slot<>NEW.slot_id THEN RAISE EXCEPTION 'SHARE_PAYOUT_AWARD_MISMATCH'; END IF;
  PERFORM 1 FROM tontine.cycles WHERE id=NEW.cycle_id FOR UPDATE;
  SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0) INTO received FROM tontine.cycle_share_contribution_allocations a WHERE a.cycle_id=NEW.cycle_id;
  SELECT COALESCE(sum(p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0)),0) INTO paid FROM tontine.cycle_share_payouts p WHERE p.cycle_id=NEW.cycle_id;
  SELECT COALESCE(sum(amount),0) INTO refunds_paid FROM tontine.cycle_share_exit_events WHERE cycle_id=NEW.cycle_id AND event_type='REFUND_PAID';
  SELECT GREATEST(0,COALESCE(sum(amount) FILTER(WHERE event_type='REFUND_DUE'),0)-COALESCE(sum(amount) FILTER(WHERE event_type='REFUND_PAID'),0)) INTO refunds_reserved FROM tontine.cycle_share_exit_events WHERE cycle_id=NEW.cycle_id;
  available:=received-paid-refunds_paid-refunds_reserved;
  IF NEW.amount>GREATEST(0,available) THEN RAISE EXCEPTION 'SHARE_PAYOUT_EXCEEDS_REAL_CASH'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycle_share_payout_guard ON tontine.cycle_share_payouts;
CREATE TRIGGER cycle_share_payout_guard BEFORE INSERT ON tontine.cycle_share_payouts
FOR EACH ROW EXECUTE FUNCTION tontine.validate_cycle_share_payout();

CREATE OR REPLACE FUNCTION tontine.validate_cycle_share_exit_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cycle_status text; awarded boolean; due_amount bigint; already_paid bigint; received bigint; paid bigint; refunds_paid bigint; reserved_other bigint;
BEGIN
  IF NEW.event_type='EXIT_REQUESTED' THEN
    IF EXISTS(SELECT 1 FROM tontine.cycle_share_payouts WHERE slot_id=NEW.slot_id) THEN RAISE EXCEPTION 'EXIT_AFTER_PAYOUT_REQUIRED'; END IF;
  ELSIF NEW.event_type='EXIT_AFTER_PAYOUT' THEN
    IF NOT EXISTS(SELECT 1 FROM tontine.cycle_share_payouts WHERE slot_id=NEW.slot_id) THEN RAISE EXCEPTION 'EXIT_REQUIRES_ACTUAL_PAYOUT'; END IF;
    IF EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=NEW.slot_id AND e.event_type='EXIT_AFTER_PAYOUT'
      AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=e.slot_id AND t.created_at>e.created_at)
      AND e.amount>COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=e.slot_id AND a.allocated_at>e.created_at),0)) THEN RAISE EXCEPTION 'EXIT_OBLIGATION_STILL_OPEN'; END IF;
  ELSIF NEW.event_type='AWARD_CANCELLED' THEN
    IF NEW.award_id IS NULL OR NOT EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.id=NEW.award_id AND a.slot_id=NEW.slot_id) THEN RAISE EXCEPTION 'AWARD_CANCELLATION_SOURCE_INVALID'; END IF;
    IF NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.id=NEW.reference_event_id AND e.slot_id=NEW.slot_id AND e.event_type='EXIT_REQUESTED') THEN RAISE EXCEPTION 'AWARD_CANCELLATION_REQUIRES_EXIT'; END IF;
    IF EXISTS(SELECT 1 FROM tontine.cycle_share_payouts WHERE slot_id=NEW.slot_id) THEN RAISE EXCEPTION 'PAID_AWARD_CANNOT_BE_CANCELLED'; END IF;
  ELSIF NEW.event_type='REFUND_DUE' THEN
    IF NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.id=NEW.reference_event_id AND e.slot_id=NEW.slot_id AND e.event_type='EXIT_REQUESTED') THEN
      RAISE EXCEPTION 'REFUND_DUE_REQUIRES_EXIT_REQUEST';
    END IF;
    IF EXISTS(SELECT 1 FROM tontine.cycle_share_payouts WHERE slot_id=NEW.slot_id) THEN RAISE EXCEPTION 'PAID_SHARE_CANNOT_REFUND'; END IF;
    IF EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.slot_id=NEW.slot_id AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events x WHERE x.slot_id=NEW.slot_id AND x.event_type='AWARD_CANCELLED' AND x.award_id=a.id)) THEN RAISE EXCEPTION 'DRAWN_AWARD_MUST_BE_CANCELLED_BEFORE_REFUND'; END IF;
    IF NEW.amount>COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=NEW.slot_id),0) THEN RAISE EXCEPTION 'REFUND_EXCEEDS_ACTUAL_CONTRIBUTIONS'; END IF;
  ELSIF NEW.event_type='REFUND_PAID' THEN
    SELECT status INTO cycle_status FROM tontine.cycles WHERE id=NEW.cycle_id FOR UPDATE;
    IF cycle_status<>'COMPLETED' THEN RAISE EXCEPTION 'REFUND_REQUIRES_COMPLETED_CYCLE'; END IF;
    SELECT amount INTO due_amount FROM tontine.cycle_share_exit_events WHERE id=NEW.reference_event_id AND slot_id=NEW.slot_id AND event_type='REFUND_DUE' FOR UPDATE;
    IF due_amount IS NULL THEN RAISE EXCEPTION 'REFUND_DUE_NOT_FOUND'; END IF;
    SELECT COALESCE(sum(amount),0) INTO already_paid FROM tontine.cycle_share_exit_events WHERE reference_event_id=NEW.reference_event_id AND event_type='REFUND_PAID';
    IF already_paid+NEW.amount>due_amount THEN RAISE EXCEPTION 'REFUND_EXCEEDS_DUE'; END IF;
    SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0) INTO received FROM tontine.cycle_share_contribution_allocations a WHERE a.cycle_id=NEW.cycle_id;
    SELECT COALESCE(sum(p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0)),0) INTO paid FROM tontine.cycle_share_payouts p WHERE p.cycle_id=NEW.cycle_id;
    SELECT COALESCE(sum(amount),0) INTO refunds_paid FROM tontine.cycle_share_exit_events WHERE cycle_id=NEW.cycle_id AND event_type='REFUND_PAID';
    SELECT GREATEST(0,COALESCE(sum(amount) FILTER(WHERE event_type='REFUND_DUE'),0)-COALESCE(sum(amount) FILTER(WHERE event_type='REFUND_PAID'),0)-(due_amount-already_paid)) INTO reserved_other FROM tontine.cycle_share_exit_events WHERE cycle_id=NEW.cycle_id;
    IF NEW.method IS NULL THEN RAISE EXCEPTION 'REFUND_PAYMENT_METHOD_REQUIRED'; END IF;
    IF NEW.amount>GREATEST(0,received-paid-refunds_paid-reserved_other) THEN RAISE EXCEPTION 'REFUND_EXCEEDS_REAL_CASH'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycle_share_exit_event_guard ON tontine.cycle_share_exit_events;
CREATE TRIGGER cycle_share_exit_event_guard BEFORE INSERT ON tontine.cycle_share_exit_events
FOR EACH ROW EXECUTE FUNCTION tontine.validate_cycle_share_exit_event();

CREATE OR REPLACE FUNCTION tontine.validate_cycle_share_allocation_adjustment()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE base_amount bigint; previous_delta bigint; v_contribution_id uuid; contribution_net bigint; total_allocated bigint; v_cycle_id uuid; v_slot_id uuid; received bigint; paid bigint; refunds_paid bigint; refunds_reserved bigint;
BEGIN
  SELECT a.amount,a.contribution_id,a.cycle_id,a.slot_id INTO base_amount,v_contribution_id,v_cycle_id,v_slot_id FROM tontine.cycle_share_contribution_allocations a WHERE a.id=NEW.allocation_id FOR UPDATE;
  IF base_amount IS NULL THEN RAISE EXCEPTION 'ALLOCATION_NOT_FOUND'; END IF;
  SELECT COALESCE(sum(amount_delta),0) INTO previous_delta FROM tontine.cycle_share_allocation_adjustments WHERE allocation_id=NEW.allocation_id;
  IF base_amount+previous_delta+NEW.amount_delta<0 THEN RAISE EXCEPTION 'ALLOCATION_ADJUSTMENT_NEGATIVE'; END IF;
  IF EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=v_slot_id AND e.event_type='EXIT_REQUESTED') THEN RAISE EXCEPTION 'ALLOCATION_SLOT_EXITING'; END IF;
  SELECT c.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.contribution_adjustments x WHERE x.contribution_id=c.id),0) INTO contribution_net FROM tontine.contributions c WHERE c.id=v_contribution_id FOR UPDATE;
  SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0)+NEW.amount_delta INTO total_allocated FROM tontine.cycle_share_contribution_allocations a WHERE a.contribution_id=v_contribution_id;
  IF total_allocated>contribution_net THEN RAISE EXCEPTION 'ALLOCATION_ADJUSTMENT_EXCEEDS_CONTRIBUTION'; END IF;
  IF EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=v_slot_id AND e.event_type='REFUND_DUE' AND e.amount>COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=v_slot_id),0)) THEN RAISE EXCEPTION 'ALLOCATION_ADJUSTMENT_BELOW_REFUND_DUE'; END IF;
  PERFORM 1 FROM tontine.cycles WHERE id=v_cycle_id FOR UPDATE;
  SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0) INTO received FROM tontine.cycle_share_contribution_allocations a WHERE a.cycle_id=v_cycle_id;
  SELECT COALESCE(sum(p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0)),0) INTO paid FROM tontine.cycle_share_payouts p WHERE p.cycle_id=v_cycle_id;
  SELECT COALESCE(sum(amount),0) INTO refunds_paid FROM tontine.cycle_share_exit_events WHERE cycle_id=v_cycle_id AND event_type='REFUND_PAID';
  SELECT GREATEST(0,COALESCE(sum(amount) FILTER(WHERE event_type='REFUND_DUE'),0)-COALESCE(sum(amount) FILTER(WHERE event_type='REFUND_PAID'),0)) INTO refunds_reserved FROM tontine.cycle_share_exit_events WHERE cycle_id=v_cycle_id;
  IF received+NEW.amount_delta-paid-refunds_paid-refunds_reserved<0 THEN RAISE EXCEPTION 'ALLOCATION_ADJUSTMENT_EXCEEDS_AVAILABLE_CASH'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycle_share_allocation_adjustment_guard ON tontine.cycle_share_allocation_adjustments;
CREATE TRIGGER cycle_share_allocation_adjustment_guard BEFORE INSERT ON tontine.cycle_share_allocation_adjustments
FOR EACH ROW EXECUTE FUNCTION tontine.validate_cycle_share_allocation_adjustment();

CREATE OR REPLACE FUNCTION tontine.validate_cycle_share_payout_adjustment()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE base_amount bigint; previous_delta bigint; v_cycle_id uuid; received bigint; paid bigint; refunds_paid bigint; refunds_reserved bigint; available bigint;
BEGIN
  SELECT p.amount,p.cycle_id INTO base_amount,v_cycle_id FROM tontine.cycle_share_payouts p WHERE p.id=NEW.payout_id FOR UPDATE;
  IF base_amount IS NULL THEN RAISE EXCEPTION 'PAYOUT_NOT_FOUND'; END IF;
  SELECT COALESCE(sum(amount_delta),0) INTO previous_delta FROM tontine.cycle_share_payout_adjustments WHERE payout_id=NEW.payout_id;
  IF base_amount+previous_delta+NEW.amount_delta<0 THEN RAISE EXCEPTION 'PAYOUT_ADJUSTMENT_NEGATIVE'; END IF;
  PERFORM 1 FROM tontine.cycles WHERE id=v_cycle_id FOR UPDATE;
  SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0) INTO received FROM tontine.cycle_share_contribution_allocations a WHERE a.cycle_id=v_cycle_id;
  SELECT COALESCE(sum(p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0)),0)+NEW.amount_delta INTO paid FROM tontine.cycle_share_payouts p WHERE p.cycle_id=v_cycle_id;
  SELECT COALESCE(sum(amount),0) INTO refunds_paid FROM tontine.cycle_share_exit_events WHERE cycle_id=v_cycle_id AND event_type='REFUND_PAID';
  SELECT GREATEST(0,COALESCE(sum(amount) FILTER(WHERE event_type='REFUND_DUE'),0)-COALESCE(sum(amount) FILTER(WHERE event_type='REFUND_PAID'),0)) INTO refunds_reserved FROM tontine.cycle_share_exit_events WHERE cycle_id=v_cycle_id;
  available:=received-paid-refunds_paid-refunds_reserved;
  IF available<0 THEN RAISE EXCEPTION 'PAYOUT_ADJUSTMENT_EXCEEDS_REAL_CASH'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycle_share_payout_adjustment_guard ON tontine.cycle_share_payout_adjustments;
CREATE TRIGGER cycle_share_payout_adjustment_guard BEFORE INSERT ON tontine.cycle_share_payout_adjustments
FOR EACH ROW EXECUTE FUNCTION tontine.validate_cycle_share_payout_adjustment();

CREATE OR REPLACE FUNCTION tontine.validate_share_unit_close()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_slot_id uuid; exit_type text; exit_amount bigint; exit_created timestamptz; remaining bigint;
BEGIN
  SELECT s.id INTO v_slot_id FROM tontine.cycle_share_slots s WHERE s.share_unit_id=NEW.share_unit_id ORDER BY s.created_at DESC LIMIT 1;
  IF v_slot_id IS NULL THEN RAISE EXCEPTION 'SHARE_UNIT_HAS_NO_CYCLE_SLOT'; END IF;
  SELECT e.event_type,e.amount,e.created_at INTO exit_type,exit_amount,exit_created
    FROM tontine.cycle_share_exit_events e WHERE e.slot_id=v_slot_id AND e.event_type IN ('EXIT_REQUESTED','EXIT_AFTER_PAYOUT') ORDER BY e.created_at DESC LIMIT 1;
  IF exit_type IS NULL THEN RAISE EXCEPTION 'SHARE_UNIT_CLOSE_REQUIRES_EXIT'; END IF;
  IF exit_type='EXIT_AFTER_PAYOUT' THEN
    SELECT GREATEST(0,exit_amount-COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0))
      INTO remaining FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=v_slot_id AND a.allocated_at>exit_created;
    IF remaining>0 THEN RAISE EXCEPTION 'SHARE_UNIT_HAS_OUTSTANDING_OBLIGATION'; END IF;
  ELSIF NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=v_slot_id AND e.event_type='REFUND_DUE') THEN
    RAISE EXCEPTION 'SHARE_UNIT_CLOSE_REQUIRES_REFUND_DUE';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS membership_share_unit_close_guard ON tontine.membership_share_unit_events;
CREATE TRIGGER membership_share_unit_close_guard BEFORE INSERT ON tontine.membership_share_unit_events
FOR EACH ROW EXECUTE FUNCTION tontine.validate_share_unit_close();

CREATE OR REPLACE FUNCTION tontine.validate_cycle_share_transfer()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE current_holder uuid; award_exists boolean; target_ok boolean; slot_cycle uuid;
BEGIN
  SELECT cycle_id,COALESCE((SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id ORDER BY t.created_at DESC LIMIT 1),s.membership_id)
    INTO slot_cycle,current_holder FROM tontine.cycle_share_slots s WHERE s.id=NEW.slot_id FOR UPDATE;
  IF slot_cycle IS NULL OR slot_cycle<>NEW.cycle_id OR current_holder<>NEW.from_membership_id THEN RAISE EXCEPTION 'SHARE_TRANSFER_HOLDER_MISMATCH'; END IF;
  SELECT EXISTS(SELECT 1 FROM tontine.cycle_share_payouts WHERE slot_id=NEW.slot_id) INTO award_exists;
  IF NOT award_exists THEN RAISE EXCEPTION 'SHARE_TRANSFER_REQUIRES_ACTUAL_PAYOUT'; END IF;
  IF (SELECT baseline.event_type FROM (
        SELECT 'EXIT_AFTER_PAYOUT'::text AS event_type,e.created_at FROM tontine.cycle_share_exit_events e WHERE e.slot_id=NEW.slot_id AND e.event_type='EXIT_AFTER_PAYOUT'
        UNION ALL SELECT 'TRANSFER'::text AS event_type,t.created_at FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=NEW.slot_id
      ) baseline ORDER BY created_at DESC LIMIT 1) IS DISTINCT FROM 'EXIT_AFTER_PAYOUT' THEN RAISE EXCEPTION 'SHARE_TRANSFER_REQUIRES_EXIT_REQUEST'; END IF;
  SELECT EXISTS(SELECT 1 FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id WHERE m.id=NEW.to_membership_id AND m.group_id=(SELECT group_id FROM tontine.cycles WHERE id=NEW.cycle_id) AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE' AND u.role='MEMBER') INTO target_ok;
  IF NOT target_ok THEN RAISE EXCEPTION 'SHARE_TRANSFER_REPLACEMENT_NOT_ELIGIBLE'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cycle_share_transfer_guard ON tontine.cycle_share_transfer_events;
CREATE TRIGGER cycle_share_transfer_guard BEFORE INSERT ON tontine.cycle_share_transfer_events
FOR EACH ROW EXECUTE FUNCTION tontine.validate_cycle_share_transfer();

COMMIT;
