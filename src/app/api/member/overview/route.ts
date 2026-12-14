import { randomBytes, randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { inTransaction, query } from "@/lib/db";
import { getCurrentUser, requireAdmin, type AuthUser } from "@/lib/session";
import { assertSameOrigin } from "@/lib/security";

export const runtime = "nodejs";

function text(value: unknown, max = 500): string {
  if (typeof value !== "string") throw new Error("INVALID_INPUT");
  const result = value.trim();
  if (!result || result.length > max) throw new Error("INVALID_INPUT");
  return result;
}
function positiveAmount(value: unknown): string {
  const raw = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^\d{1,15}$/.test(raw) || BigInt(raw) <= 0n) throw new Error("INVALID_AMOUNT");
  return raw;
}
function dateOnly(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) throw new Error("INVALID_DATE");
  return raw;
}
async function enumValue(client: import("pg").PoolClient, typeName: string, value: unknown): Promise<string> {
  const candidate = text(value, 40);
  const result = await client.query<{ label: string }>(
    `SELECT e.enumlabel AS label
       FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
       JOIN pg_enum e ON e.enumtypid=t.oid
      WHERE n.nspname='tontine' AND t.typname=$1 AND e.enumlabel=$2`,
    [typeName, candidate]
  );
  if (!result.rowCount) throw new Error("INVALID_ENUM_VALUE");
  return candidate;
}

type MemberRateRow = { frequency: string; amount: string; effective_from: string; effective_to: string | null };

function dateString(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? "").slice(0, 10);
}

function periodCount(frequency: string, from: string, today: string): number {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${today}T00:00:00.000Z`);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) return 0;
  const days = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (frequency === "DAY") return days;
  if (frequency === "WEEK") return Math.floor((days - 1) / 7) + 1;
  if (frequency === "MONTH") return (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth() + 1;
  return 0;
}

function addPeriod(from: string, frequency: string, periods: number): string | null {
  if (periods <= 0) return from;
  const date = new Date(`${from}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return null;
  if (frequency === "DAY") date.setUTCDate(date.getUTCDate() + periods);
  else if (frequency === "WEEK") date.setUTCDate(date.getUTCDate() + periods * 7);
  else if (frequency === "MONTH") {
    const day = date.getUTCDate();
    const targetMonth = date.getUTCMonth() + periods;
    date.setUTCDate(1);
    date.setUTCMonth(targetMonth);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, lastDay));
  } else return null;
  return date.toISOString().slice(0, 10);
}

async function readMemberOverview(user: AuthUser) {
  if (user.role !== "MEMBER") throw new Error("MEMBER_ACCESS_REQUIRED");

  const groupResult = await query<{ id: string; name: string }>(
    "SELECT id,name FROM tontine.groups ORDER BY created_at LIMIT 1"
  );
  const group = groupResult.rows[0];
  if (!group) throw new Error("GROUP_NOT_FOUND");

  // Les membres suspendus/archivés conservent la consultation de leur historique.
  // Seules les routes d'opérations et de présence appliquent les contrôles d'éligibilité.
  const membershipResult = await query<{ id: string; group_id: string }>(
    `SELECT id,group_id FROM tontine.memberships
      WHERE user_id=$1 AND group_id=$2
      ORDER BY created_at DESC LIMIT 1`,
    [user.id, group.id]
  );
  const membership = membershipResult.rows[0];
  if (!membership) throw new Error("MEMBERSHIP_NOT_FOUND");

  const [settings, onlineMembers, contributions, draws, openCycle, ratesResult,
    groupCollections, groupDraws, groupMembers, shareHistory, shareCount, cycleShareSlots, cycleShareSummary, cycleShareDraws, cycleShareParticipants,
    cycleSharePayouts, serverTime, proofs] = await Promise.all([
    query(`SELECT ss.site_name,ss.admin_display_name,ss.logo_url,$1::text AS group_name,
                  CASE WHEN EXISTS(SELECT 1 FROM tontine.site_logo_versions) THEN '/api/site/logo' ELSE ss.logo_url END AS effective_logo_url
             FROM tontine.site_settings ss WHERE ss.id=1`, [group.name]),
    query(`SELECT m.id,u.whatsapp_name,p.last_seen_at
             FROM tontine.member_presence p JOIN tontine.memberships m ON m.id=p.membership_id
             JOIN tontine.users u ON u.id=m.user_id
            WHERE m.group_id=$1 AND p.last_seen_at>=now()-interval '60 seconds'
              AND m.suspended_at IS NULL AND m.archived_at IS NULL
              AND u.status='ACTIVE' AND u.role='MEMBER'
            ORDER BY p.last_seen_at DESC`, [group.id]),
    query(`SELECT c.id,(c.amount+COALESCE((SELECT sum(a.amount_delta) FROM tontine.contribution_adjustments a WHERE a.contribution_id=c.id),0))::text AS amount,
                  c.payment_date,c.paid_at,c.method::text,c.reference_note,u.whatsapp_name AS member_name
             FROM tontine.contributions c JOIN tontine.memberships m ON m.id=c.member_id
             JOIN tontine.users u ON u.id=m.user_id
            WHERE c.member_id=$1 ORDER BY c.payment_date DESC,c.paid_at DESC LIMIT 500`, [membership.id]),
    query(`SELECT d.id,d.cycle_id,d.member_id,d.draw_number,d.selected_at,d.animation_started_at,d.animation_duration_ms,
                  cy.cycle_number,u.whatsapp_name AS member_name,col.id AS collection_id,col.amount::text AS collected_amount,col.collected_at
             FROM tontine.draws d JOIN tontine.cycles cy ON cy.id=d.cycle_id
             JOIN tontine.memberships m ON m.id=d.member_id JOIN tontine.users u ON u.id=m.user_id
             LEFT JOIN tontine.collections col ON col.draw_id=d.id
            WHERE d.member_id=$1 ORDER BY cy.cycle_number DESC,d.draw_number DESC LIMIT 200`, [membership.id]),
    query(`SELECT id,cycle_number,status,started_at,daily_contribution_per_share::text,reference_target_per_share::text FROM tontine.cycles
            WHERE group_id=$1 AND status='OPEN' ORDER BY cycle_number DESC LIMIT 1`, [group.id]),
    query<MemberRateRow>(`SELECT frequency,amount::text,effective_from::text,effective_to::text
             FROM tontine.contribution_rates WHERE group_id=$1 AND effective_from<=CURRENT_DATE
            ORDER BY effective_from DESC LIMIT 100`, [group.id]),
    query(`SELECT * FROM (
              SELECT c.id,d.cycle_id,d.member_id,
                     (c.amount+COALESCE((SELECT sum(a.amount_delta) FROM tontine.collection_adjustments a WHERE a.collection_id=c.id),0))::text AS amount,
                     c.collected_at,c.method::text,c.note,u.whatsapp_name AS member_name,cy.cycle_number,d.draw_number,'ROULETTE'::text AS source
                FROM tontine.collections c JOIN tontine.draws d ON d.id=c.draw_id
                JOIN tontine.cycles cy ON cy.id=d.cycle_id JOIN tontine.memberships m ON m.id=d.member_id
                JOIN tontine.users u ON u.id=m.user_id WHERE cy.group_id=$1
              UNION ALL
              SELECT mc.id,mc.cycle_id,mc.member_id,
                     (mc.amount+COALESCE((SELECT sum(a.amount_delta) FROM tontine.manual_collection_adjustments a WHERE a.manual_collection_id=mc.id),0))::text AS amount,
                     mc.collected_at,mc.method::text,mc.note,u.whatsapp_name AS member_name,cy.cycle_number,NULL::integer AS draw_number,'MANUEL'::text AS source
                FROM tontine.manual_collections mc JOIN tontine.cycles cy ON cy.id=mc.cycle_id
                JOIN tontine.memberships m ON m.id=mc.member_id JOIN tontine.users u ON u.id=m.user_id
               WHERE mc.group_id=$1
            ) shared_collections ORDER BY collected_at DESC LIMIT 200`, [group.id]),
    query(`SELECT d.id,d.cycle_id,d.member_id,d.draw_number,d.selected_at,d.animation_started_at,d.animation_duration_ms,
                  cy.cycle_number,u.whatsapp_name AS member_name,col.id AS collection_id,col.amount::text AS collected_amount,col.collected_at
             FROM tontine.draws d JOIN tontine.cycles cy ON cy.id=d.cycle_id
             JOIN tontine.memberships m ON m.id=d.member_id JOIN tontine.users u ON u.id=m.user_id
             LEFT JOIN tontine.collections col ON col.draw_id=d.id
            WHERE cy.group_id=$1 ORDER BY cy.cycle_number DESC,d.draw_number DESC LIMIT 200`, [group.id]),
    query(`SELECT m.id,u.whatsapp_name FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
            WHERE m.group_id=$1 AND m.suspended_at IS NULL AND m.archived_at IS NULL
              AND u.status='ACTIVE' AND u.role='MEMBER' ORDER BY u.whatsapp_name`, [group.id]),
    query(`SELECT sh.id,sh.share_count,sh.effective_from::text,sh.reason,sh.created_at
             FROM tontine.membership_share_history sh
            WHERE sh.membership_id=$1 ORDER BY sh.effective_from DESC,sh.created_at DESC LIMIT 100`, [membership.id]),
    query<{ share_count: number }>(`SELECT share_count FROM tontine.membership_share_history
             WHERE membership_id=$1 AND effective_from<=CURRENT_DATE
            ORDER BY effective_from DESC LIMIT 1`, [membership.id]),
    query(`SELECT s.id AS slot_id,s.cycle_id,s.unit_number,c.cycle_number,c.daily_contribution_per_share::text,c.reference_target_per_share::text,
                  (SELECT a.id FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id) AS award_id,
                  (SELECT d.draw_number FROM tontine.cycle_share_draws d WHERE d.slot_id=s.id) AS draw_number,
                  (SELECT (p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0))::text FROM tontine.cycle_share_payouts p WHERE p.slot_id=s.id) AS payout_amount,
                  (SELECT GREATEST(0,b.amount-COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=s.id AND a.allocated_at>b.created_at),0))::text
                     FROM (SELECT e.amount,e.created_at FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type='EXIT_AFTER_PAYOUT'
                           UNION ALL SELECT t.outstanding_amount,t.created_at FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id) b ORDER BY b.created_at DESC LIMIT 1) AS outstanding_balance,
                  COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=s.id),0)::text AS allocated_amount,
                  (c.daily_contribution_per_share*GREATEST(0,CURRENT_DATE-c.started_at::date+1))::text AS expected_amount
             FROM tontine.cycle_share_slots s JOIN tontine.cycles c ON c.id=s.cycle_id
            WHERE s.membership_id=$1 OR (SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id ORDER BY t.created_at DESC LIMIT 1)=$1
            ORDER BY c.cycle_number DESC,s.unit_number`, [membership.id]),
    query(`SELECT c.id AS cycle_id,c.cycle_number,c.status,c.daily_contribution_per_share::text,c.reference_target_per_share::text,
                  COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0)::text AS allocated_amount,
                  COALESCE(c.daily_contribution_per_share*GREATEST(0,CURRENT_DATE-c.started_at::date+1),0)::text AS expected_per_share,
                  count(DISTINCT s.id)::int AS share_count
             FROM tontine.cycles c LEFT JOIN tontine.cycle_share_slots s ON s.cycle_id=c.id AND (s.membership_id=$1 OR (SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id ORDER BY t.created_at DESC LIMIT 1)=$1)
             LEFT JOIN tontine.cycle_share_contribution_allocations a ON a.slot_id=s.id
            WHERE c.group_id=$2 AND c.status='OPEN' GROUP BY c.id LIMIT 1`, [membership.id,group.id]),
    query(`SELECT d.id,d.cycle_id,d.slot_id,d.draw_number,d.selected_at,d.animation_started_at,d.animation_duration_ms,
                  c.cycle_number,s.unit_number,u.whatsapp_name AS member_name
             FROM tontine.cycle_share_draws d JOIN tontine.cycles c ON c.id=d.cycle_id
             JOIN tontine.cycle_share_slots s ON s.id=d.slot_id JOIN tontine.memberships m ON m.id=s.membership_id
             JOIN tontine.users u ON u.id=m.user_id WHERE c.group_id=$1 ORDER BY d.selected_at DESC LIMIT 100`, [group.id]),
    query(`SELECT s.id AS slot_id,s.cycle_id,s.unit_number,s.membership_id AS member_id,u.whatsapp_name,
                  EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id) AS awarded
             FROM tontine.cycle_share_slots s JOIN tontine.cycles c ON c.id=s.cycle_id
             JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id
            WHERE c.group_id=$1 AND (c.status='OPEN' OR c.id=(SELECT id FROM tontine.cycles WHERE group_id=$1 ORDER BY cycle_number DESC LIMIT 1)) AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE' AND u.role='MEMBER'
            ORDER BY s.unit_number,u.whatsapp_name`, [group.id]),
    query(`SELECT p.id,p.cycle_id,p.slot_id,(p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0))::text AS amount,p.paid_at,p.method::text,p.note,c.cycle_number,s.unit_number,u.whatsapp_name AS member_name
             FROM tontine.cycle_share_payouts p JOIN tontine.cycles c ON c.id=p.cycle_id
             JOIN tontine.cycle_share_slots s ON s.id=p.slot_id JOIN tontine.memberships m ON m.id=s.membership_id
             JOIN tontine.users u ON u.id=m.user_id WHERE c.group_id=$1 ORDER BY p.paid_at DESC LIMIT 200`, [group.id]),
    query<{ server_now: string; server_date: string }>(
      "SELECT clock_timestamp()::text AS server_now,CURRENT_DATE::text AS server_date"
    ),
    query(`SELECT id,member_id,source_type,source_id,file_name,mime_type,byte_size,created_at
             FROM tontine.proof_attachments WHERE member_id=$1 ORDER BY created_at DESC LIMIT 300`, [membership.id])
  ]);

  const today = dateString(serverTime.rows[0]?.server_date);
  const rateRows = ratesResult.rows;
  const currentShareCount = Number(shareCount.rows[0]?.share_count ?? 1);
  const activeRates = ["DAY", "WEEK", "MONTH"].flatMap(frequency => {
    const currentRate = rateRows.find(rate => rate.frequency === frequency &&
      (!rate.effective_to || rate.effective_to >= today));
    return currentRate ? [{ frequency, rate: currentRate }] : [];
  });
  // La table des cotisations ne porte pas de fréquence par paiement.
  // Si plusieurs fréquences sont simultanément actives, ne pas attribuer
  // arbitrairement le même paiement à plusieurs échéanciers.
  const contributionStatuses: Array<{frequency:string;status:string;expected:string;paid:string;balance:string;missingAmount:string;advanceAmount:string;periods:number;overduePeriods:number;nextDueDate:string|null;shareCount:number}> = activeRates.length === 1 ? activeRates.map(({ frequency, rate: currentRate }) => {
    const periods = periodCount(frequency, dateString(currentRate.effective_from), today);
    const paid = contributions.rows
      .filter(row => dateString(row.payment_date) >= dateString(currentRate.effective_from))
      .reduce((sum, row) => sum + BigInt(String(row.amount ?? 0)), 0n);
    const expected = BigInt(currentRate.amount) * BigInt(periods) * BigInt(currentShareCount);
    const missingAmount = paid < expected ? expected - paid : 0n;
    const advanceAmount = paid > expected ? paid - expected : 0n;
    const unitAmount = BigInt(currentRate.amount) * BigInt(currentShareCount);
    const overduePeriods = missingAmount > 0n && unitAmount > 0n
      ? Number((missingAmount + unitAmount - 1n) / unitAmount) : 0;
    return {
      frequency, status: paid < expected ? "EN_RETARD" : paid > expected ? "EN_AVANCE" : "A_JOUR",
      expected: expected.toString(), paid: paid.toString(), balance: (paid - expected).toString(),
      missingAmount: missingAmount.toString(), advanceAmount: advanceAmount.toString(), periods,
      overduePeriods,
      nextDueDate: addPeriod(dateString(currentRate.effective_from), frequency, periods),
      shareCount: currentShareCount
    };
  }) : [];
  let contributionStatusNote = activeRates.length > 1
    ? "Plusieurs fréquences sont actives. Le registre ne rattache pas chaque paiement à une fréquence ; le statut est donc laissé non calculé pour éviter une estimation trompeuse."
    : activeRates.length === 0 ? "Aucun tarif de cotisation actif." : undefined;
  const cycleSummary = cycleShareSummary.rows[0] ?? null;
  if (cycleSummary?.daily_contribution_per_share && Number(cycleSummary.share_count ?? 0)===0) {
    contributionStatuses.splice(0, contributionStatuses.length);
    contributionStatusNote = "Inscription ou parts en attente du prochain cycle : aucune part n’a été intégrée au cycle actif.";
  } else if (cycleSummary?.daily_contribution_per_share) {
    const expected = BigInt(String(cycleSummary.expected_per_share ?? 0)) * BigInt(Number(cycleSummary.share_count ?? 0));
    const paid = BigInt(String(cycleSummary.allocated_amount ?? 0));
    const missing = expected > paid ? expected - paid : 0n;
    const advance = paid > expected ? paid - expected : 0n;
    contributionStatuses.splice(0, contributionStatuses.length, {
      frequency: "DAY", status: paid < expected ? "EN_RETARD" : paid > expected ? "EN_AVANCE" : "A_JOUR",
      expected: expected.toString(), paid: paid.toString(), balance: (paid-expected).toString(),
      missingAmount: missing.toString(), advanceAmount: advance.toString(), periods: 0,
      overduePeriods: 0, nextDueDate: null, shareCount: Number(cycleSummary.share_count ?? 0)
    });
  }

  return {
    settings: settings.rows[0] ? {
      site_name: settings.rows[0].site_name,
      admin_display_name: settings.rows[0].admin_display_name,
      logo_url: settings.rows[0].effective_logo_url,
      group_name: group.name
    } : { site_name: "Tontine", admin_display_name: "", logo_url: null, group_name: group.name },
    onlineMembers: onlineMembers.rows,
    memberId: membership.id,
    contributions: contributions.rows,
    draws: draws.rows,
    openCycle: openCycle.rows[0] ?? null,
    rates: rateRows,
    groupCollections: groupCollections.rows,
    groupDraws: groupDraws.rows,
    groupMembers: groupMembers.rows,
    contributionStatuses,
    contributionStatusNote,
    shareHistory: shareHistory.rows,
    currentShareCount,
    cycleShareSlots: cycleShareSlots.rows,
    cycleShareSummary: cycleSummary,
    cycleShareDraws: cycleShareDraws.rows,
    cycleShareParticipants: cycleShareParticipants.rows,
    cycleSharePayouts: cycleSharePayouts.rows,
    serverNow: serverTime.rows[0]?.server_now ?? new Date().toISOString(),
    proofs: proofs.rows
  };
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Session requise" }, { status: 401 });
    const data = await readMemberOverview(user);
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message === "MEMBER_ACCESS_REQUIRED" ? 403 :
      message === "MEMBERSHIP_NOT_FOUND" ? 403 : message === "GROUP_NOT_FOUND" ? 503 : 503;
    const errorText = message === "MEMBER_ACCESS_REQUIRED" ? "Cet espace est réservé aux membres." :
      message === "MEMBERSHIP_NOT_FOUND" ? "Aucune appartenance au groupe n’est associée à ce compte." :
      "Chargement de votre espace membre impossible.";
    if (status === 503) console.error("[member/overview] Lecture impossible", error);
    return NextResponse.json({ error: errorText }, { status, headers: { "Cache-Control": "private, no-store" } });
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const admin = await requireAdmin();
    const body = await request.json() as Record<string, unknown>;
    const action = text(body.action, 40);
    const result = await inTransaction(async client => {
      const groupResult = await client.query<{ id: string }>("SELECT id FROM tontine.groups ORDER BY created_at LIMIT 1 FOR UPDATE");
      const groupId = groupResult.rows[0]?.id;
      if (!groupId) throw new Error("GROUP_NOT_FOUND");

      if (action === "set_branding") {
        const siteName = text(body.siteName,100);
        const adminDisplayName = text(body.adminDisplayName,100);
        const groupName = text(body.groupName,100);
        if (body.logoUrl !== undefined && body.logoUrl !== null && typeof body.logoUrl !== "string") throw new Error("INVALID_LOGO_URL");
        const logoRaw = typeof body.logoUrl === "string" ? body.logoUrl.trim() : "";
        if (logoRaw.length > 2048) throw new Error("INVALID_LOGO_URL");
        let logoUrl: string | null = null;
        if (logoRaw) {
          if (logoRaw.startsWith("/") && !logoRaw.startsWith("//")) logoUrl = logoRaw;
          else {
            let parsed: URL;
            try { parsed = new URL(logoRaw); } catch { throw new Error("INVALID_LOGO_URL"); }
            if (parsed.protocol !== "https:") throw new Error("INVALID_LOGO_URL");
            logoUrl = parsed.toString();
          }
        }
        const updated = await client.query(`UPDATE tontine.site_settings SET site_name=$1,admin_display_name=$2,logo_url=$3,updated_at=now()
          WHERE id=1 RETURNING site_name,admin_display_name,logo_url,updated_at`,[siteName,adminDisplayName,logoUrl]);
        if (!updated.rowCount) throw new Error("SITE_SETTINGS_NOT_FOUND");
        const updatedGroup = await client.query("UPDATE tontine.groups SET name=$1 WHERE id=$2 RETURNING id,name,currency",[groupName,groupId]);
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'SITE_BRANDING_UPDATED','SITE_SETTINGS',NULL,$2::jsonb)",[admin.id,JSON.stringify({siteName,adminDisplayName,logoUrl,groupName})]);
        return { action, settings: updated.rows[0], group: updatedGroup.rows[0] };
      }

      if (action === "create_cycle") {
        const open = await client.query("SELECT id FROM tontine.cycles WHERE group_id=$1 AND status='OPEN' FOR UPDATE", [groupId]);
        if (open.rowCount) throw new Error("OPEN_CYCLE_EXISTS");
        const max = await client.query<{ next_number: string }>("SELECT COALESCE(MAX(cycle_number),0)+1 AS next_number FROM tontine.cycles WHERE group_id=$1", [groupId]);
        const inserted = await client.query("INSERT INTO tontine.cycles(group_id,cycle_number,created_by) VALUES($1,$2,$3) RETURNING id,cycle_number,status", [groupId,max.rows[0].next_number,admin.id]);
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'CYCLE_CREATED','CYCLE',$2,$3::jsonb)", [admin.id,inserted.rows[0].id,JSON.stringify({ cycleNumber: inserted.rows[0].cycle_number })]);
        return { action, cycle: inserted.rows[0] };
      }

      if (action === "set_contribution_rate" || action === "set_distribution_rate") {
        const frequency = text(body.frequency, 10).toUpperCase();
        const amount = positiveAmount(body.amount);
        const effectiveFrom = dateOnly(body.effectiveFrom);
        const table = action === "set_contribution_rate" ? "contribution_rates" : "distribution_rates";
        const allowed = action === "set_contribution_rate" ? ["DAY","WEEK","MONTH"] : ["WEEK","MONTH"];
        if (!allowed.includes(frequency)) throw new Error("INVALID_FREQUENCY");
        const conflictingRate = await client.query(`SELECT id FROM tontine.${table}
          WHERE group_id=$1 AND frequency=$2 AND effective_to IS NULL AND effective_from >= $3::date FOR UPDATE`, [groupId,frequency,effectiveFrom]);
        if (conflictingRate.rowCount) throw new Error("RATE_EFFECTIVE_DATE_CONFLICT");
        await client.query(`UPDATE tontine.${table} SET effective_to=$3::date WHERE group_id=$1 AND frequency=$2 AND effective_to IS NULL AND effective_from < $3::date`, [groupId,frequency,effectiveFrom]);
        const inserted = await client.query(`INSERT INTO tontine.${table}(group_id,frequency,amount,effective_from,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id,frequency,amount::text,effective_from`, [groupId,frequency,amount,effectiveFrom,admin.id]);
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5::jsonb)", [admin.id,"RATE_CREATED",table,inserted.rows[0].id,JSON.stringify({ frequency, amount, effectiveFrom })]);
        return { action, rate: inserted.rows[0] };
      }

      if (action === "set_member_shares") {
        const memberId = text(body.memberId, 36);
        const sharesRaw = typeof body.shareCount === "number" ? String(body.shareCount) : typeof body.shareCount === "string" ? body.shareCount.trim() : "";
        if (!/^[1-9]\d{0,2}$/.test(sharesRaw) || Number(sharesRaw) > 100) throw new Error("INVALID_SHARE_COUNT");
        const effectiveFrom = dateOnly(body.effectiveFrom);
        const reason = text(body.reason, 500);
        if (reason.length < 5) throw new Error("INVALID_REASON");
        const member = await client.query("SELECT id FROM tontine.memberships WHERE id=$1 AND group_id=$2 FOR UPDATE", [memberId, groupId]);
        if (!member.rowCount) throw new Error("MEMBER_NOT_FOUND");
        const inserted = await client.query(`INSERT INTO tontine.membership_share_history(membership_id,share_count,effective_from,reason,created_by)
          VALUES($1,$2,$3,$4,$5) RETURNING id,membership_id,share_count,effective_from,reason,created_at`, [memberId, Number(sharesRaw), effectiveFrom, reason, admin.id]);
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'MEMBER_SHARES_SET','MEMBERSHIP',$2,$3::jsonb)", [admin.id, memberId, JSON.stringify({ shareCount: Number(sharesRaw), effectiveFrom, reason })]);
        return { action, shareHistory: inserted.rows[0] };
      }

      if (action === "record_contribution") {
        const memberId = text(body.memberId, 36);
        const amount = positiveAmount(body.amount);
        const paymentDate = dateOnly(body.paymentDate);
        const method = await enumValue(client,"payment_method",body.method);
        const note = typeof body.note === "string" ? body.note.trim().slice(0,500) : null;
        const member = await client.query(`SELECT m.id FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
          WHERE m.id=$1 AND m.group_id=$2 AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE' AND u.role='MEMBER' FOR UPDATE OF m,u`,[memberId,groupId]);
        if (!member.rowCount) throw new Error("MEMBER_NOT_ELIGIBLE");
        const inserted = await client.query(`INSERT INTO tontine.contributions(group_id,member_id,amount,payment_date,method,reference_note,recorded_by)
          VALUES($1,$2,$3,$4,$5::tontine.payment_method,$6,$7) RETURNING id,amount::text,payment_date,paid_at`,[groupId,memberId,amount,paymentDate,method,note,admin.id]);
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'CONTRIBUTION_RECORDED','CONTRIBUTION',$2,$3::jsonb)",[admin.id,inserted.rows[0].id,JSON.stringify({ memberId,amount,paymentDate,method })]);
        return { action, contribution: inserted.rows[0] };
      }

      if (action === "draw") {
        const requestId = text(body.requestId,36);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) throw new Error("INVALID_REQUEST_ID");
        const claim = await client.query("INSERT INTO tontine.operation_idempotency(request_key,actor_id,action) VALUES($1,$2,'DRAW') ON CONFLICT(request_key) DO NOTHING RETURNING request_key",[requestId,admin.id]);
        if (!claim.rowCount) {
          const previous = await client.query<{ actor_id:string; action:string; response:unknown }>("SELECT actor_id,action,response FROM tontine.operation_idempotency WHERE request_key=$1",[requestId]);
          if (!previous.rowCount || previous.rows[0].actor_id !== admin.id || previous.rows[0].action !== "DRAW") throw new Error("IDEMPOTENCY_CONFLICT");
          if (!previous.rows[0].response) throw new Error("REQUEST_IN_PROGRESS");
          return { action, replayed:true, draw:previous.rows[0].response };
        }
        const cycleId = text(body.cycleId,36);
        const cycle = await client.query<{ id:string; group_id:string; cycle_number:string }>("SELECT id,group_id,cycle_number FROM tontine.cycles WHERE id=$1 AND group_id=$2 AND status='OPEN' FOR UPDATE",[cycleId,groupId]);
        if (!cycle.rowCount) throw new Error("OPEN_CYCLE_NOT_FOUND");
        const eligible = await client.query<{ id:string }>(`SELECT m.id FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
          WHERE m.group_id=$1 AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE' AND u.role='MEMBER'
            AND NOT EXISTS(SELECT 1 FROM tontine.draws d WHERE d.cycle_id=$2 AND d.member_id=m.id)
            AND NOT EXISTS(SELECT 1 FROM tontine.manual_collections mc WHERE mc.cycle_id=$2 AND mc.member_id=m.id)
          ORDER BY m.id FOR UPDATE OF m`,[groupId,cycleId]);
        if (!eligible.rowCount) throw new Error("NO_ELIGIBLE_MEMBER");
        const winner = eligible.rows[randomInt(0,eligible.rows.length)];
        const count = await client.query<{ next_number:number }>("SELECT COALESCE(MAX(draw_number),0)+1 AS next_number FROM tontine.draws WHERE cycle_id=$1",[cycleId]);
        const proof = randomBytes(32).toString("hex");
        const inserted = await client.query(`INSERT INTO tontine.draws(cycle_id,member_id,draw_number,random_proof,created_by,animation_started_at,animation_duration_ms)
          VALUES($1,$2,$3,$4,$5,now()+interval '3 seconds',6000) RETURNING id,cycle_id,member_id,draw_number,selected_at,random_proof,animation_started_at,animation_duration_ms`,[cycleId,winner.id,count.rows[0].next_number,proof,admin.id]);
        const remaining = await client.query(`SELECT count(*)::int AS count FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
          WHERE m.group_id=$1 AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE' AND u.role='MEMBER'
            AND NOT EXISTS(SELECT 1 FROM tontine.draws d WHERE d.cycle_id=$2 AND d.member_id=m.id)
            AND NOT EXISTS(SELECT 1 FROM tontine.manual_collections mc WHERE mc.cycle_id=$2 AND mc.member_id=m.id)`,[groupId,cycleId]);
        if (remaining.rows[0].count === 0) await client.query("UPDATE tontine.cycles SET status='COMPLETED',completed_at=now() WHERE id=$1 AND status='OPEN'",[cycleId]);
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'DRAW_CREATED','DRAW',$2,$3::jsonb)",[admin.id,inserted.rows[0].id,JSON.stringify({ cycleId, drawNumber: inserted.rows[0].draw_number, winnerMembershipId:winner.id, proof })]);
        const response = { action, replayed:false, draw: inserted.rows[0], remaining: remaining.rows[0].count };
        await client.query("UPDATE tontine.operation_idempotency SET response=$2::jsonb WHERE request_key=$1 AND actor_id=$3",[requestId,JSON.stringify(response),admin.id]);
        return response;
      }

      if (action === "record_collection") {
        const drawId = text(body.drawId,36);
        const amount = positiveAmount(body.amount);
        const method = await enumValue(client,"payment_method",body.method);
        const note = typeof body.note === "string" ? body.note.trim().slice(0,500) : null;
        const draw = await client.query("SELECT id FROM tontine.draws WHERE id=$1 FOR UPDATE",[drawId]);
        if (!draw.rowCount) throw new Error("DRAW_NOT_FOUND");
        const alreadyCollected = await client.query("SELECT id FROM tontine.collections WHERE draw_id=$1",[drawId]);
        if (alreadyCollected.rowCount) throw new Error("COLLECTION_ALREADY_RECORDED");
        const inserted = await client.query(`INSERT INTO tontine.collections(draw_id,amount,method,note,validated_by)
          VALUES($1,$2,$3::tontine.payment_method,$4,$5) RETURNING id,draw_id,amount::text,collected_at`,[drawId,amount,method,note,admin.id]);
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'COLLECTION_RECORDED','COLLECTION',$2,$3::jsonb)",[admin.id,inserted.rows[0].id,JSON.stringify({ drawId,amount,method })]);
        return { action, collection: inserted.rows[0] };
      }

      if (action === "record_manual_collection") {
        const cycleId = text(body.cycleId, 36);
        const memberId = text(body.memberId, 36);
        const amount = positiveAmount(body.amount);
        const method = await enumValue(client,"payment_method",body.method);
        const note = typeof body.note === "string" ? body.note.trim().slice(0,500) : null;
        const cycle = await client.query("SELECT id FROM tontine.cycles WHERE id=$1 AND group_id=$2 AND status='OPEN' FOR UPDATE",[cycleId,groupId]);
        if (!cycle.rowCount) throw new Error("OPEN_CYCLE_NOT_FOUND");
        const eligible = await client.query(`SELECT m.id FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
          WHERE m.id=$1 AND m.group_id=$2 AND m.suspended_at IS NULL AND m.archived_at IS NULL
            AND u.status='ACTIVE' AND u.role='MEMBER' FOR UPDATE OF m,u`,[memberId,groupId]);
        if (!eligible.rowCount) throw new Error("MEMBER_NOT_ELIGIBLE");
        const priorAward = await client.query(`SELECT 1 FROM tontine.draws WHERE cycle_id=$1 AND member_id=$2
          UNION ALL SELECT 1 FROM tontine.manual_collections WHERE cycle_id=$1 AND member_id=$2 LIMIT 1`,[cycleId,memberId]);
        if (priorAward.rowCount) throw new Error("MEMBER_ALREADY_AWARDED");
        const inserted = await client.query(`INSERT INTO tontine.manual_collections(group_id,cycle_id,member_id,amount,method,note,validated_by)
          VALUES($1,$2,$3,$4,$5::tontine.payment_method,$6,$7)
          RETURNING id,cycle_id,member_id,amount::text,method::text,note,collected_at`,[groupId,cycleId,memberId,amount,method,note,admin.id]);
        const remaining = await client.query(`SELECT count(*)::int AS count FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
          WHERE m.group_id=$1 AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE' AND u.role='MEMBER'
            AND NOT EXISTS(SELECT 1 FROM tontine.draws d WHERE d.cycle_id=$2 AND d.member_id=m.id)
            AND NOT EXISTS(SELECT 1 FROM tontine.manual_collections mc WHERE mc.cycle_id=$2 AND mc.member_id=m.id)`,[groupId,cycleId]);
        if (remaining.rows[0].count === 0) await client.query("UPDATE tontine.cycles SET status='COMPLETED',completed_at=now() WHERE id=$1 AND status='OPEN'",[cycleId]);
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'MANUAL_COLLECTION_RECORDED','MANUAL_COLLECTION',$2,$3::jsonb)",[admin.id,inserted.rows[0].id,JSON.stringify({ cycleId,memberId,amount,method,note })]);
        return { action, manualCollection: inserted.rows[0], remaining: remaining.rows[0].count };
      }

      if (action === "adjust_contribution" || action === "adjust_collection" || action === "adjust_manual_collection") {
        const sourceId = text(body.sourceId,36);
        const deltaRaw = typeof body.amountDelta === "number" ? String(body.amountDelta) : typeof body.amountDelta === "string" ? body.amountDelta.trim() : "";
        if (!/^-?\d{1,15}$/.test(deltaRaw) || BigInt(deltaRaw) === 0n) throw new Error("INVALID_AMOUNT_DELTA");
        const reason = text(body.reason,1000);
        if (reason.length < 5) throw new Error("INVALID_REASON");
        const adjustment = await enumValue(client,"adjustment_type",body.adjustment);
        const table = action === "adjust_contribution" ? "contribution_adjustments" : action === "adjust_manual_collection" ? "manual_collection_adjustments" : "collection_adjustments";
        const fk = action === "adjust_contribution" ? "contribution_id" : action === "adjust_manual_collection" ? "manual_collection_id" : "collection_id";
        const sourceTable = action === "adjust_contribution" ? "contributions" : action === "adjust_manual_collection" ? "manual_collections" : "collections";
        const source = await client.query<{id:string;amount:string}>(`SELECT id,amount::text FROM tontine.${sourceTable} WHERE id=$1 FOR UPDATE`,[sourceId]);
        if (!source.rowCount) throw new Error("SOURCE_NOT_FOUND");
        const currentAdjustments = await client.query<{total:string}>(`SELECT COALESCE(sum(amount_delta),0)::text AS total FROM tontine.${table} WHERE ${fk}=$1`,[sourceId]);
        if (BigInt(source.rows[0].amount)+BigInt(currentAdjustments.rows[0].total)+BigInt(deltaRaw)<0n) throw new Error("INVALID_ADJUSTMENT_TOTAL");
        const inserted = await client.query(`INSERT INTO tontine.${table}(${fk},amount_delta,adjustment,reason,authorized_by)
          VALUES($1,$2,$3::tontine.adjustment_type,$4,$5) RETURNING id,amount_delta::text,adjustment::text,reason,created_at`,[sourceId,deltaRaw,adjustment,reason,admin.id]);
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'FINANCIAL_ADJUSTMENT', $2,$3,$4::jsonb)",[admin.id,table,inserted.rows[0].id,JSON.stringify({ sourceId,amountDelta:deltaRaw,adjustment,reason })]);
        return { action, adjustment: inserted.rows[0] };
      }
      throw new Error("UNKNOWN_ACTION");
    });
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const constraint = error && typeof error === "object" && "constraint" in error ? String((error as {constraint?:unknown}).constraint??"") : "";
    const isAwardConflict = constraint === "cycle_awards_cycle_member_key";
    const isShareDateConflict = constraint === "membership_share_history_member_date_unique";
    const status = isAwardConflict || isShareDateConflict ? 409 : message === "UNAUTHORIZED" ? 403
      : ["RATE_EFFECTIVE_DATE_CONFLICT","OPEN_CYCLE_EXISTS","MEMBER_NOT_ELIGIBLE","MEMBER_ALREADY_AWARDED","COLLECTION_ALREADY_RECORDED","OPEN_CYCLE_NOT_FOUND","NO_ELIGIBLE_MEMBER","IDEMPOTENCY_CONFLICT","REQUEST_IN_PROGRESS"].includes(message) ? 409
      : message === "SOURCE_NOT_FOUND" || message === "DRAW_NOT_FOUND" || message === "SITE_SETTINGS_NOT_FOUND" || message === "MEMBER_NOT_FOUND" ? 404
      : message.startsWith("INVALID_") || message === "UNKNOWN_ACTION" ? 400 : 500;
    const safe: Record<string,string> = {
      UNAUTHORIZED:"Accès administrateur requis", INVALID_INPUT:"Données invalides", INVALID_AMOUNT:"Montant invalide",
      INVALID_AMOUNT_DELTA:"Le montant de régularisation doit être non nul", INVALID_ADJUSTMENT_TOTAL:"La régularisation ferait passer le montant net sous zéro", INVALID_DATE:"Date invalide", INVALID_ENUM_VALUE:"Valeur de liste invalide",
      INVALID_FREQUENCY:"Fréquence invalide", INVALID_SHARE_COUNT:"Le nombre de parts doit être compris entre 1 et 100", MEMBER_NOT_FOUND:"Membre introuvable", RATE_EFFECTIVE_DATE_CONFLICT:"Une date d’effet identique ou antérieure existe déjà pour cette fréquence", INVALID_REQUEST_ID:"Identifiant de requête invalide", IDEMPOTENCY_CONFLICT:"Identifiant de requête déjà utilisé", REQUEST_IN_PROGRESS:"Cette demande est déjà en cours", INVALID_REASON:"Justification trop courte", OPEN_CYCLE_EXISTS:"Un cycle est déjà ouvert",
      MEMBER_NOT_ELIGIBLE:"Ce membre est suspendu, archivé ou inactif", MEMBER_ALREADY_AWARDED:"Ce membre a déjà été bénéficiaire dans ce cycle", OPEN_CYCLE_NOT_FOUND:"Cycle ouvert introuvable",
      NO_ELIGIBLE_MEMBER:"Aucun membre éligible pour ce cycle", DRAW_NOT_FOUND:"Tirage introuvable", COLLECTION_ALREADY_RECORDED:"Le ramassage de ce tour est déjà enregistré", SOURCE_NOT_FOUND:"Opération source introuvable",
      GROUP_NOT_FOUND:"Groupe unique introuvable", SITE_SETTINGS_NOT_FOUND:"Paramètres du site introuvables", INVALID_LOGO_URL:"Le logo doit être une URL HTTPS ou un chemin local commençant par /", UNKNOWN_ACTION:"Action inconnue"
    };
    console.error("[admin/ledger]", message);
    return NextResponse.json({ error: isAwardConflict ? "Ce membre a déjà été bénéficiaire dans ce cycle" : isShareDateConflict ? "Un historique de parts existe déjà pour cette date" : safe[message] ?? "Opération impossible. Vérifiez le registre et les journaux serveur." }, { status });
  }
}
