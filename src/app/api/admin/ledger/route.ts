import { randomBytes, randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { inTransaction, query } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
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

export async function GET() {
  try {
    await requireAdmin();
    const [group, settings, cycles, rates, contributions, draws, collections, manualCollections, members, onlineMembers, methods, adjustmentTypes, adjustments, serverTime, shareHistory, proofs, logoVersions] = await Promise.all([
      query<{ id: string; name: string; currency: string }>("SELECT id,name,currency FROM tontine.groups ORDER BY created_at LIMIT 1"),
      query("SELECT site_name,admin_display_name,logo_url,updated_at FROM tontine.site_settings WHERE id=1"),
      query(`SELECT c.id,c.cycle_number,c.status,c.started_at,c.completed_at,
                    count(d.id)::int AS draw_count,
                    (SELECT count(*)::int FROM tontine.manual_collections mc WHERE mc.cycle_id=c.id) AS manual_count,
                    (count(d.id)+(SELECT count(*)::int FROM tontine.manual_collections mc WHERE mc.cycle_id=c.id))::int AS assigned_count,
                    (SELECT count(*)::int FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
                      WHERE m.group_id=c.group_id AND m.suspended_at IS NULL AND m.archived_at IS NULL
                        AND u.status='ACTIVE' AND u.role='MEMBER') AS eligible_count
               FROM tontine.cycles c LEFT JOIN tontine.draws d ON d.cycle_id=c.id
              GROUP BY c.id ORDER BY c.cycle_number DESC LIMIT 30`),
      query(`SELECT id,frequency,amount::text,effective_from,effective_to FROM tontine.contribution_rates ORDER BY effective_from DESC LIMIT 30`),
      query(`SELECT c.id,(c.amount+COALESCE((SELECT sum(a.amount_delta) FROM tontine.contribution_adjustments a WHERE a.contribution_id=c.id),0))::text AS amount,c.payment_date,c.paid_at,c.method::text,c.reference_note,
                    u.whatsapp_name AS member_name,u.phone
               FROM tontine.contributions c JOIN tontine.memberships m ON m.id=c.member_id
               JOIN tontine.users u ON u.id=m.user_id ORDER BY c.paid_at DESC LIMIT 100`),
      query(`SELECT d.id,d.cycle_id,d.member_id,d.draw_number,d.selected_at,d.animation_started_at,d.animation_duration_ms,u.whatsapp_name AS member_name,u.phone,
                    cy.cycle_number, col.id AS collection_id,col.amount::text AS collected_amount,col.collected_at
               FROM tontine.draws d JOIN tontine.cycles cy ON cy.id=d.cycle_id
               JOIN tontine.memberships m ON m.id=d.member_id JOIN tontine.users u ON u.id=m.user_id
               LEFT JOIN tontine.collections col ON col.draw_id=d.id
              ORDER BY cy.cycle_number DESC,d.draw_number DESC LIMIT 100`),
      query(`SELECT col.id,col.draw_id,(col.amount+COALESCE((SELECT sum(a.amount_delta) FROM tontine.collection_adjustments a WHERE a.collection_id=col.id),0))::text AS amount,col.collected_at,col.method::text,col.note,
                    u.whatsapp_name AS member_name,cy.cycle_number,d.draw_number
               FROM tontine.collections col JOIN tontine.draws d ON d.id=col.draw_id
               JOIN tontine.cycles cy ON cy.id=d.cycle_id JOIN tontine.memberships m ON m.id=d.member_id
               JOIN tontine.users u ON u.id=m.user_id ORDER BY col.collected_at DESC LIMIT 100`),
      query(`SELECT mc.id,mc.cycle_id,mc.member_id,(mc.amount+COALESCE((SELECT sum(a.amount_delta) FROM tontine.manual_collection_adjustments a WHERE a.manual_collection_id=mc.id),0))::text AS amount,mc.collected_at,mc.method::text,mc.note,
                    u.whatsapp_name AS member_name,cy.cycle_number,u.phone
               FROM tontine.manual_collections mc JOIN tontine.cycles cy ON cy.id=mc.cycle_id
               JOIN tontine.memberships m ON m.id=mc.member_id JOIN tontine.users u ON u.id=m.user_id
              ORDER BY mc.collected_at DESC LIMIT 100`),
      query(`SELECT m.id,u.whatsapp_name,u.phone,u.status,m.suspended_at,m.archived_at,COALESCE(sh.share_count,1)::int AS share_count,sh.effective_from AS shares_effective_from
               FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
               LEFT JOIN LATERAL (SELECT share_count,effective_from FROM tontine.membership_share_history WHERE membership_id=m.id AND effective_from<=CURRENT_DATE ORDER BY effective_from DESC LIMIT 1) sh ON true
              WHERE u.role='MEMBER' ORDER BY u.whatsapp_name`),
      query(`SELECT m.id,u.whatsapp_name,u.phone,p.last_seen_at FROM tontine.member_presence p
               JOIN tontine.memberships m ON m.id=p.membership_id JOIN tontine.users u ON u.id=m.user_id
              WHERE p.last_seen_at >= now()-interval '60 seconds' AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE'
              ORDER BY p.last_seen_at DESC`),
      query<{ enumlabel: string }>(`SELECT e.enumlabel FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
        JOIN pg_enum e ON e.enumtypid=t.oid WHERE n.nspname='tontine' AND t.typname='payment_method' ORDER BY e.enumsortorder`),
      query<{ enumlabel: string }>(`SELECT e.enumlabel FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
        JOIN pg_enum e ON e.enumtypid=t.oid WHERE n.nspname='tontine' AND t.typname='adjustment_type' ORDER BY e.enumsortorder`),
      query(`SELECT 'CONTRIBUTION' AS source,a.id,a.amount_delta::text,a.adjustment::text,a.reason,a.created_at
               FROM tontine.contribution_adjustments a
             UNION ALL
             SELECT 'COLLECTION',a.id,a.amount_delta::text,a.adjustment::text,a.reason,a.created_at
               FROM tontine.collection_adjustments a
             UNION ALL
             SELECT 'MANUAL_COLLECTION',a.id,a.amount_delta::text,a.adjustment::text,a.reason,a.created_at
               FROM tontine.manual_collection_adjustments a ORDER BY created_at DESC LIMIT 100`),
      query<{server_now:string}>("SELECT clock_timestamp()::text AS server_now"),
      query(`SELECT sh.id,sh.share_count,sh.effective_from,sh.reason,sh.created_at,u.whatsapp_name AS member_name
        FROM tontine.membership_share_history sh JOIN tontine.memberships m ON m.id=sh.membership_id
        JOIN tontine.users u ON u.id=m.user_id ORDER BY sh.effective_from DESC,sh.created_at DESC LIMIT 200`),
      query(`SELECT id,member_id,source_type,source_id,file_name,mime_type,byte_size,created_at
        FROM tontine.proof_attachments ORDER BY created_at DESC LIMIT 300`),
      query(`SELECT id,file_name,mime_type,byte_size,width,height,sha256,created_at FROM tontine.site_logo_versions ORDER BY created_at DESC,id DESC LIMIT 20`)
    ]);
    return NextResponse.json({ group: group.rows[0] ?? null, settings: settings.rows[0] ? {...settings.rows[0],logo_url:logoVersions.rowCount?"/api/site/logo":settings.rows[0].logo_url} : null, cycles: cycles.rows, rates: rates.rows,
      contributions: contributions.rows, draws: draws.rows, collections: collections.rows, manualCollections: manualCollections.rows,
      members: members.rows, onlineMembers: onlineMembers.rows, paymentMethods: methods.rows.map(x => x.enumlabel), adjustmentTypes: adjustmentTypes.rows.map(x => x.enumlabel), adjustments: adjustments.rows, serverNow: serverTime.rows[0].server_now, shareHistory: shareHistory.rows, proofs: proofs.rows, logoVersions: logoVersions.rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return NextResponse.json({ error: message === "UNAUTHORIZED" ? "Accès administrateur requis" : "Lecture du registre impossible" }, { status: message === "UNAUTHORIZED" ? 403 : 503 });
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
        throw new Error("USE_MULTI_SHARE_CYCLE_API");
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
        if (!/^(0|[1-9]\d{0,2})$/.test(sharesRaw) || Number(sharesRaw) > 100) throw new Error("INVALID_SHARE_COUNT");
        const effectiveFrom = dateOnly(body.effectiveFrom);
        const notBackdated = await client.query("SELECT $1::date>=CURRENT_DATE AS ok", [effectiveFrom]);
        if (!notBackdated.rows[0].ok) throw new Error("SHARE_HISTORY_CANNOT_BE_BACKDATED");
        const reason = text(body.reason, 500);
        if (reason.length < 5) throw new Error("INVALID_REASON");
        const member = await client.query("SELECT id FROM tontine.memberships WHERE id=$1 AND group_id=$2 FOR UPDATE", [memberId, groupId]);
        if (!member.rowCount) throw new Error("MEMBER_NOT_FOUND");
        const inserted = await client.query(`INSERT INTO tontine.membership_share_history(membership_id,share_count,effective_from,reason,created_by)
          VALUES($1,$2,$3,$4,$5) RETURNING id,membership_id,share_count,effective_from,reason,created_at`, [memberId, Number(sharesRaw), effectiveFrom, reason, admin.id]);
        const activeCycle = await client.query("SELECT id FROM tontine.cycles WHERE group_id=$1 AND status='OPEN' ORDER BY cycle_number DESC LIMIT 1 FOR UPDATE", [groupId]);
        if (activeCycle.rowCount) {
          await client.query(`INSERT INTO tontine.membership_cycle_waitlist(membership_id,requested_share_count,target_cycle_id,reason,created_by)
            VALUES($1,$2,$3,'SHARES_CHANGED',$4)`, [memberId, Number(sharesRaw), activeCycle.rows[0].id, admin.id]);
        }
        await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'MEMBER_SHARES_SET','MEMBERSHIP',$2,$3::jsonb)", [admin.id, memberId, JSON.stringify({ shareCount: Number(sharesRaw), effectiveFrom, reason, queuedForNextCycle: Boolean(activeCycle.rowCount) })]);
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
        throw new Error("USE_MULTI_SHARE_DRAW_API");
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
        const adjustedNet = BigInt(source.rows[0].amount)+BigInt(currentAdjustments.rows[0].total)+BigInt(deltaRaw);
        if (adjustedNet<0n) throw new Error("INVALID_ADJUSTMENT_TOTAL");
        if (action === "adjust_contribution") {
          const allocated = await client.query<{ total: string }>("SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0)::text AS total FROM tontine.cycle_share_contribution_allocations a WHERE a.contribution_id=$1", [sourceId]);
          if (adjustedNet < BigInt(allocated.rows[0].total)) throw new Error("ADJUSTMENT_BELOW_ALLOCATED");
        }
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
      : ["RATE_EFFECTIVE_DATE_CONFLICT","OPEN_CYCLE_EXISTS","ADJUSTMENT_BELOW_ALLOCATED","MEMBER_NOT_ELIGIBLE","MEMBER_ALREADY_AWARDED","COLLECTION_ALREADY_RECORDED","OPEN_CYCLE_NOT_FOUND","NO_ELIGIBLE_MEMBER","IDEMPOTENCY_CONFLICT","REQUEST_IN_PROGRESS","SHARE_HISTORY_CANNOT_BE_BACKDATED"].includes(message) ? 409
      : message === "SOURCE_NOT_FOUND" || message === "DRAW_NOT_FOUND" || message === "SITE_SETTINGS_NOT_FOUND" || message === "MEMBER_NOT_FOUND" ? 404
      : message.startsWith("INVALID_") || message === "UNKNOWN_ACTION" || message.startsWith("USE_MULTI_SHARE_") ? 400 : 500;
    const safe: Record<string,string> = {
      UNAUTHORIZED:"Accès administrateur requis", INVALID_INPUT:"Données invalides", INVALID_AMOUNT:"Montant invalide",
      INVALID_AMOUNT_DELTA:"Le montant de régularisation doit être non nul", INVALID_ADJUSTMENT_TOTAL:"La régularisation ferait passer le montant net sous zéro", ADJUSTMENT_BELOW_ALLOCATED:"La régularisation ne peut pas réduire une cotisation sous le montant déjà affecté aux parts", INVALID_DATE:"Date invalide", INVALID_ENUM_VALUE:"Valeur de liste invalide",
      INVALID_FREQUENCY:"Fréquence invalide", INVALID_SHARE_COUNT:"Le nombre de parts doit être compris entre 0 et 100", MEMBER_NOT_FOUND:"Membre introuvable", RATE_EFFECTIVE_DATE_CONFLICT:"Une date d’effet identique ou antérieure existe déjà pour cette fréquence", INVALID_REQUEST_ID:"Identifiant de requête invalide", IDEMPOTENCY_CONFLICT:"Identifiant de requête déjà utilisé", REQUEST_IN_PROGRESS:"Cette demande est déjà en cours", INVALID_REASON:"Justification trop courte", SHARE_HISTORY_CANNOT_BE_BACKDATED:"Une modification de parts ne peut pas prendre effet dans le passé.", OPEN_CYCLE_EXISTS:"Un cycle est déjà ouvert",
      MEMBER_NOT_ELIGIBLE:"Ce membre est suspendu, archivé ou inactif", MEMBER_ALREADY_AWARDED:"Ce membre a déjà été bénéficiaire dans ce cycle", OPEN_CYCLE_NOT_FOUND:"Cycle ouvert introuvable",
      NO_ELIGIBLE_MEMBER:"Aucun membre éligible pour ce cycle", DRAW_NOT_FOUND:"Tirage introuvable", COLLECTION_ALREADY_RECORDED:"Le ramassage de ce tour est déjà enregistré", SOURCE_NOT_FOUND:"Opération source introuvable",
      GROUP_NOT_FOUND:"Groupe unique introuvable", SITE_SETTINGS_NOT_FOUND:"Paramètres du site introuvables", INVALID_LOGO_URL:"Le logo doit être une URL HTTPS ou un chemin local commençant par /", UNKNOWN_ACTION:"Action inconnue", USE_MULTI_SHARE_CYCLE_API:"Utilisez le module de gestion des parts pour créer un cycle tarifé.", USE_MULTI_SHARE_DRAW_API:"Utilisez la roulette par part du module de gestion des parts."
    };
    console.error("[admin/ledger]", message);
    return NextResponse.json({ error: isAwardConflict ? "Ce membre a déjà été bénéficiaire dans ce cycle" : isShareDateConflict ? "Un historique de parts existe déjà pour cette date" : safe[message] ?? "Opération impossible. Vérifiez le registre et les journaux serveur." }, { status });
  }
}
