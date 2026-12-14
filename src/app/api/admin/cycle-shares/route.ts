import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { inTransaction, query } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { assertSameOrigin } from "@/lib/security";

export const runtime = "nodejs";
const str=(v:unknown,max=500)=>{if(typeof v!=="string"||!v.trim()||v.trim().length>max)throw new Error("INVALID_INPUT");return v.trim();};
const amount=(v:unknown)=>{const s=typeof v==="number"?String(v):typeof v==="string"?v.trim():"";if(!/^\d{1,15}$/.test(s)||BigInt(s)<=0n)throw new Error("INVALID_AMOUNT");return s;};
const uuid=(v:unknown)=>{const s=str(v,36);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s))throw new Error("INVALID_UUID");return s;};
async function poolFor(client:import("pg").PoolClient,cycleId:string){
 const r=await client.query(`SELECT
   COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.cycle_id=$1),0)::text AS received,
   COALESCE((SELECT sum(p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0)) FROM tontine.cycle_share_payouts p WHERE p.cycle_id=$1),0)::text AS paid,
   COALESCE((SELECT sum(e.amount) FROM tontine.cycle_share_exit_events e WHERE e.cycle_id=$1 AND e.event_type='REFUND_PAID'),0)::text AS refunds,
   GREATEST(0,COALESCE((SELECT sum(e.amount) FROM tontine.cycle_share_exit_events e WHERE e.cycle_id=$1 AND e.event_type='REFUND_DUE'),0)-COALESCE((SELECT sum(e.amount) FROM tontine.cycle_share_exit_events e WHERE e.cycle_id=$1 AND e.event_type='REFUND_PAID'),0))::text AS reserved_refunds`,[cycleId]);
 const received=BigInt(r.rows[0].received),spent=BigInt(r.rows[0].paid)+BigInt(r.rows[0].refunds);
 const reserved=BigInt(r.rows[0].reserved_refunds);
 return {received:received.toString(),paid:r.rows[0].paid,refunds:r.rows[0].refunds,reservedRefunds:reserved.toString(),available:(received>spent+reserved?received-spent-reserved:0n).toString()};
}
export async function GET(){
 try{await requireAdmin();
  const [cycles,slots,draws,manual,payouts,waitlist,exits,transfers,allocations,contributions,methods,allocationAdjustments,payoutAdjustments,serverTime]=await Promise.all([
   query(`SELECT c.id,c.cycle_number,c.status,c.started_at,c.completed_at,c.daily_contribution_per_share::text,c.reference_target_per_share::text,c.configuration_locked_at,
     (SELECT count(*)::int FROM tontine.cycle_share_slots s WHERE s.cycle_id=c.id) AS slot_count,
     (SELECT count(*)::int FROM tontine.cycle_share_awards a WHERE a.cycle_id=c.id) AS awarded_count,
     COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.cycle_id=c.id),0)::text AS actual_received,
     COALESCE((SELECT sum(p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0)) FROM tontine.cycle_share_payouts p WHERE p.cycle_id=c.id),0)::text AS actual_paid,
     COALESCE((SELECT sum(e.amount) FROM tontine.cycle_share_exit_events e WHERE e.cycle_id=c.id AND e.event_type='REFUND_PAID'),0)::text AS refunds_paid
    FROM tontine.cycles c ORDER BY c.cycle_number DESC LIMIT 30`),
   query(`SELECT s.id AS slot_id,s.cycle_id,s.membership_id,s.unit_number,holder.id AS current_membership_id,hu.whatsapp_name AS member_name,hu.phone,
     (SELECT (c.daily_contribution_per_share * GREATEST(0,(CURRENT_DATE-c.started_at::date+1)))::text FROM tontine.cycles c WHERE c.id=s.cycle_id) AS expected_contribution,
     (SELECT a.id FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id) AS award_id,
     (SELECT d.id FROM tontine.cycle_share_draws d WHERE d.slot_id=s.id) AS draw_id,
     (SELECT (p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0))::text FROM tontine.cycle_share_payouts p WHERE p.slot_id=s.id) AS payout_amount,
     (SELECT GREATEST(0,b.amount-COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=s.id AND a.allocated_at>b.created_at),0))::text
        FROM (SELECT e.amount,e.created_at FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type='EXIT_AFTER_PAYOUT'
              UNION ALL SELECT t.outstanding_amount,t.created_at FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id) b ORDER BY b.created_at DESC LIMIT 1) AS outstanding_balance,
     (SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0))::text FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=s.id) AS allocated_contributions,
     (EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type='EXIT_REQUESTED') OR EXISTS(
       SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type='EXIT_AFTER_PAYOUT'
        AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id AND t.created_at>e.created_at)
        AND e.amount>COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=s.id AND a.allocated_at>e.created_at),0))) AS exit_requested,
     (SELECT e.event_type FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id ORDER BY e.created_at DESC LIMIT 1) AS last_exit_event,
     (SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id ORDER BY t.created_at DESC LIMIT 1) AS transferred_to
    FROM tontine.cycle_share_slots s
    JOIN LATERAL (SELECT COALESCE((SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id ORDER BY t.created_at DESC LIMIT 1),s.membership_id) AS id) holder ON true
    JOIN tontine.memberships m ON m.id=holder.id JOIN tontine.users hu ON hu.id=m.user_id
    ORDER BY s.cycle_id,s.unit_number,hu.whatsapp_name`),
   query(`SELECT d.*,s.unit_number,u.whatsapp_name AS member_name FROM tontine.cycle_share_draws d JOIN tontine.cycle_share_slots s ON s.id=d.slot_id JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id ORDER BY d.selected_at DESC LIMIT 200`),
   query(`SELECT a.*,s.unit_number,u.whatsapp_name AS member_name FROM tontine.cycle_share_manual_awards a JOIN tontine.cycle_share_slots s ON s.id=a.slot_id JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id ORDER BY a.awarded_at DESC LIMIT 200`),
   query(`SELECT p.*,(p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0))::text AS effective_amount,s.unit_number,u.whatsapp_name AS member_name FROM tontine.cycle_share_payouts p JOIN tontine.cycle_share_slots s ON s.id=p.slot_id JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id ORDER BY p.paid_at DESC LIMIT 200`),
   query(`SELECT q.*,u.whatsapp_name AS member_name,u.phone FROM tontine.membership_cycle_waitlist q JOIN tontine.memberships m ON m.id=q.membership_id JOIN tontine.users u ON u.id=m.user_id JOIN tontine.cycles c ON c.id=q.target_cycle_id AND c.status='OPEN' ORDER BY q.queued_at`),
   query(`SELECT * FROM tontine.cycle_share_exit_events ORDER BY created_at DESC LIMIT 300`),
   query(`SELECT * FROM tontine.cycle_share_transfer_events ORDER BY created_at DESC LIMIT 200`),
   query(`SELECT a.*,(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0))::text AS effective_amount,s.unit_number,u.whatsapp_name AS member_name FROM tontine.cycle_share_contribution_allocations a JOIN tontine.cycle_share_slots s ON s.id=a.slot_id JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id ORDER BY a.allocated_at DESC LIMIT 500`),
   query(`SELECT c.id,c.amount::text,c.payment_date,c.paid_at,u.whatsapp_name AS member_name FROM tontine.contributions c JOIN tontine.memberships m ON m.id=c.member_id JOIN tontine.users u ON u.id=m.user_id ORDER BY c.paid_at DESC LIMIT 300`),
   query(`SELECT e.enumlabel FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace JOIN pg_enum e ON e.enumtypid=t.oid WHERE n.nspname='tontine' AND t.typname='payment_method' ORDER BY e.enumsortorder`),
   query(`SELECT x.*,a.cycle_id,a.slot_id FROM tontine.cycle_share_allocation_adjustments x JOIN tontine.cycle_share_contribution_allocations a ON a.id=x.allocation_id ORDER BY x.created_at DESC LIMIT 200`),
   query(`SELECT x.*,p.cycle_id,p.slot_id FROM tontine.cycle_share_payout_adjustments x JOIN tontine.cycle_share_payouts p ON p.id=x.payout_id ORDER BY x.created_at DESC LIMIT 200`),
   query<{server_now:string}>("SELECT clock_timestamp()::text AS server_now")
  ]);
  const pool=await Promise.all(cycles.rows.map(async c=>({cycleId:c.id,...await inTransaction(async client=>poolFor(client,String(c.id)))})));
  return NextResponse.json({cycles:cycles.rows,slots:slots.rows,draws:draws.rows,manualAwards:manual.rows,payouts:payouts.rows,waitlist:waitlist.rows,exits:exits.rows,transfers:transfers.rows,allocations:allocations.rows,contributions:contributions.rows,allocationAdjustments:allocationAdjustments.rows,payoutAdjustments:payoutAdjustments.rows,paymentMethods:methods.rows.map(x=>x.enumlabel),pools:pool,serverNow:serverTime.rows[0].server_now},{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){const m=e instanceof Error?e.message:"";return NextResponse.json({error:m==="UNAUTHORIZED"?"Accès administrateur requis":"Lecture des parts impossible"},{status:m==="UNAUTHORIZED"?403:503});}
}
export async function POST(request:NextRequest){
 try{
  assertSameOrigin(request);const admin=await requireAdmin();const body=await request.json() as Record<string,unknown>;const action=str(body.action,40);
  const result=await inTransaction(async client=>{
   const group=(await client.query<{id:string}>("SELECT id FROM tontine.groups WHERE singleton_key=1 FOR UPDATE")).rows[0];if(!group)throw new Error("GROUP_NOT_FOUND");
   if(action==="create_cycle"){
    const daily=amount(body.dailyContributionPerShare);const target="51000";
    const opened=await client.query("SELECT id FROM tontine.cycles WHERE group_id=$1 AND status='OPEN' FOR UPDATE",[group.id]);if(opened.rowCount)throw new Error("OPEN_CYCLE_EXISTS");
    const lastCycle=(await client.query<{id:string;status:string}>("SELECT id,status FROM tontine.cycles WHERE group_id=$1 ORDER BY cycle_number DESC LIMIT 1 FOR UPDATE",[group.id])).rows[0];
    if(lastCycle?.status==="COMPLETED"){
      const pending=await client.query(`SELECT
        (SELECT count(*)::int FROM tontine.draws d LEFT JOIN tontine.collections col ON col.draw_id=d.id WHERE d.cycle_id=$1 AND (col.id IS NULL OR col.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.collection_adjustments x WHERE x.collection_id=col.id),0)<=0)) AS unpaid_legacy_draws,
        (SELECT count(*)::int FROM tontine.manual_collections mc WHERE mc.cycle_id=$1 AND mc.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.manual_collection_adjustments x WHERE x.manual_collection_id=mc.id),0)<=0) AS unpaid_legacy_manuals,
        (SELECT count(*)::int FROM tontine.cycle_share_awards a LEFT JOIN tontine.cycle_share_payouts p ON p.award_id=a.id WHERE a.cycle_id=$1 AND (p.id IS NULL OR p.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_payout_adjustments x WHERE x.payout_id=p.id),0)<=0)) AS unpaid_share_awards,
        (SELECT count(*)::int FROM tontine.cycle_share_exit_events due WHERE due.cycle_id=$1 AND due.event_type='REFUND_DUE' AND due.amount>COALESCE((SELECT sum(paid.amount) FROM tontine.cycle_share_exit_events paid WHERE paid.reference_event_id=due.id AND paid.event_type='REFUND_PAID'),0)) AS pending_refunds,
        (SELECT count(*)::int FROM (
          SELECT DISTINCT ON (slot_id) slot_id,event_type,amount,created_at FROM (
            SELECT e.slot_id,'EXIT_AFTER_PAYOUT'::text AS event_type,e.amount,e.created_at FROM tontine.cycle_share_exit_events e WHERE e.cycle_id=$1 AND e.event_type='EXIT_AFTER_PAYOUT'
            UNION ALL SELECT t.slot_id,'TRANSFER'::text AS event_type,t.outstanding_amount,t.created_at FROM tontine.cycle_share_transfer_events t WHERE t.cycle_id=$1
          ) obligation_events ORDER BY slot_id,created_at DESC
        ) latest WHERE latest.event_type='EXIT_AFTER_PAYOUT' AND latest.amount>COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=latest.slot_id AND a.allocated_at>latest.created_at),0)) AS pending_obligations,
        (SELECT count(*)::int FROM tontine.cycle_share_slots s WHERE s.cycle_id=$1 AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id) AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type IN ('EXIT_REQUESTED','EXIT_AFTER_PAYOUT'))) AS unresolved_slots`,[lastCycle.id]);
      const p=pending.rows[0];if(Number(p.unpaid_legacy_draws)+Number(p.unpaid_legacy_manuals)+Number(p.unpaid_share_awards)+Number(p.pending_refunds)+Number(p.pending_obligations)+Number(p.unresolved_slots)>0)throw new Error("PREVIOUS_CYCLE_NOT_SETTLED");
    }
    const next=(await client.query<{n:string}>("SELECT COALESCE(max(cycle_number),0)+1 AS n FROM tontine.cycles WHERE group_id=$1",[group.id])).rows[0].n;
    const c=(await client.query(`INSERT INTO tontine.cycles(group_id,cycle_number,created_by,daily_contribution_per_share,reference_target_per_share,configuration_locked_at)
      VALUES($1,$2,$3,$4,$5,now()) RETURNING id,cycle_number,status,daily_contribution_per_share::text,reference_target_per_share::text`,[group.id,next,admin.id,daily,target])).rows[0];
    const members=await client.query(`SELECT m.id,
        COALESCE((SELECT h.share_count FROM tontine.membership_share_history h WHERE h.membership_id=m.id AND h.effective_from<=CURRENT_DATE ORDER BY h.effective_from DESC,h.created_at DESC LIMIT 1),1)::int AS share_count,
        (SELECT count(*)::int FROM tontine.membership_share_units su WHERE su.membership_id=m.id AND NOT EXISTS(SELECT 1 FROM tontine.membership_share_unit_events ue WHERE ue.share_unit_id=su.id AND ue.event_type='CLOSED') AND COALESCE((SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t JOIN tontine.cycle_share_slots old_slot ON old_slot.id=t.slot_id WHERE old_slot.share_unit_id=su.id ORDER BY t.created_at DESC LIMIT 1),su.membership_id)=m.id) AS owned_unit_count,
        COALESCE((SELECT max(su.unit_number) FROM tontine.membership_share_units su WHERE su.membership_id=m.id),0)::int AS max_unit_number
      FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id WHERE m.group_id=$1 AND u.role='MEMBER' ORDER BY m.id FOR UPDATE OF m`,[group.id]);
    for(const member of members.rows){
      const missing=Math.max(0,Number(member.share_count)-Number(member.owned_unit_count));
      if(missing>0)await client.query(`INSERT INTO tontine.membership_share_units(membership_id,unit_number,created_by) SELECT $1,$2+gs.unit_number,$3 FROM generate_series(1,$4) AS gs(unit_number) ON CONFLICT(membership_id,unit_number) DO NOTHING`,[member.id,member.max_unit_number,admin.id,missing]);
    }
    const snapshot=await client.query(`WITH units AS (
      SELECT u.id AS share_unit_id,u.membership_id AS base_membership_id,
        COALESCE((SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t JOIN tontine.cycle_share_slots old_slot ON old_slot.id=t.slot_id WHERE old_slot.share_unit_id=u.id ORDER BY t.created_at DESC LIMIT 1),u.membership_id) AS holder_id,
        u.created_at,u.unit_number,
        COALESCE(sh.share_count,1)::int AS desired_count
      FROM tontine.membership_share_units u
      LEFT JOIN LATERAL (SELECT h.share_count FROM tontine.membership_share_history h WHERE h.membership_id=u.membership_id AND h.effective_from<=CURRENT_DATE ORDER BY h.effective_from DESC,h.created_at DESC LIMIT 1) sh ON true
      WHERE NOT EXISTS(SELECT 1 FROM tontine.membership_share_unit_events ue WHERE ue.share_unit_id=u.id AND ue.event_type='CLOSED')
    ), active_units AS (
      SELECT share_unit_id,base_membership_id,holder_id,created_at,unit_number FROM (
        SELECT units.*,row_number() OVER(PARTITION BY base_membership_id ORDER BY unit_number,created_at)::int AS own_rank
        FROM units WHERE holder_id=base_membership_id
      ) own WHERE own_rank<=desired_count
      UNION ALL
      SELECT share_unit_id,base_membership_id,holder_id,created_at,unit_number FROM units WHERE holder_id<>base_membership_id
    ), eligible AS (
      SELECT active_units.*,row_number() OVER(PARTITION BY holder_id ORDER BY created_at,unit_number,share_unit_id)::int AS holder_unit_number
      FROM active_units JOIN tontine.memberships m ON m.id=active_units.holder_id JOIN tontine.users u ON u.id=m.user_id
      WHERE m.group_id=$1 AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE' AND u.role='MEMBER'
    )
    INSERT INTO tontine.cycle_share_slots(cycle_id,membership_id,share_unit_id,member_id,unit_number)
    SELECT $2,holder_id,share_unit_id,holder_id,holder_unit_number FROM eligible
    ON CONFLICT(cycle_id,share_unit_id) DO NOTHING`,[group.id,c.id]);
    if(snapshot.rowCount===0)throw new Error("NO_ELIGIBLE_SHARE");
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'MULTI_SHARE_CYCLE_CREATED','CYCLE',$2,$3::jsonb)",[admin.id,c.id,JSON.stringify({dailyContributionPerShare:daily,referenceTargetPerShare:target,slots:snapshot.rowCount,baseMemberships:members.rowCount})]);
    return {action,cycle:c};
   }
   if(action==="configure_existing_cycle_tariff"){
    const cycleId=uuid(body.cycleId),daily=amount(body.dailyContributionPerShare);
    const cycle=(await client.query("SELECT id,daily_contribution_per_share,configuration_locked_at,status FROM tontine.cycles WHERE id=$1 AND group_id=$2 FOR UPDATE",[cycleId,group.id])).rows[0];
    if(!cycle||cycle.status!=="OPEN")throw new Error("OPEN_CYCLE_NOT_FOUND");
    if(cycle.daily_contribution_per_share!==null||cycle.configuration_locked_at)throw new Error("CYCLE_TARIFF_ALREADY_LOCKED");
    const activity=await client.query("SELECT 1 FROM tontine.cycle_share_draws WHERE cycle_id=$1 UNION ALL SELECT 1 FROM tontine.cycle_share_manual_awards WHERE cycle_id=$1 LIMIT 1",[cycleId]);if(activity.rowCount)throw new Error("CYCLE_ALREADY_STARTED");
    const updated=(await client.query("UPDATE tontine.cycles SET daily_contribution_per_share=$2,configuration_locked_at=now() WHERE id=$1 RETURNING id,daily_contribution_per_share::text,configuration_locked_at",[cycleId,daily])).rows[0];
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'LEGACY_CYCLE_TARIFF_LOCKED','CYCLE',$2,$3::jsonb)",[admin.id,cycleId,JSON.stringify({dailyContributionPerShare:daily,reason:"Configuration initiale unique après migration 009"})]);return {action,cycle:updated};
   }
   if(action==="draw"){
    const cycleId=uuid(body.cycleId),requestKey=uuid(body.requestId??randomUUID());
    const cycle=(await client.query("SELECT id,status,daily_contribution_per_share FROM tontine.cycles WHERE id=$1 AND group_id=$2 FOR UPDATE",[cycleId,group.id])).rows[0];
    if(!cycle||cycle.status!=="OPEN")throw new Error("OPEN_CYCLE_NOT_FOUND");if(!cycle.daily_contribution_per_share)throw new Error("CYCLE_TARIFF_MISSING");
    const claim=await client.query("INSERT INTO tontine.operation_idempotency(request_key,actor_id,action) VALUES($1,$2,'SHARE_DRAW') ON CONFLICT(request_key) DO NOTHING RETURNING request_key",[requestKey,admin.id]);
    if(!claim.rowCount){const prior=await client.query<{actor_id:string;action:string;response:unknown}>("SELECT actor_id,action,response FROM tontine.operation_idempotency WHERE request_key=$1",[requestKey]);if(!prior.rowCount||prior.rows[0].actor_id!==admin.id||prior.rows[0].action!=="SHARE_DRAW")throw new Error("IDEMPOTENCY_CONFLICT");if(!prior.rows[0].response)throw new Error("REQUEST_IN_PROGRESS");return {action,replayed:true,...(prior.rows[0].response as Record<string,unknown>)};}
    const candidates=await client.query(`SELECT s.id FROM tontine.cycle_share_slots s JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id
      WHERE s.cycle_id=$1 AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE'
       AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id)
       AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type IN ('EXIT_REQUESTED','EXIT_AFTER_PAYOUT'))
      ORDER BY s.id FOR UPDATE OF s,m`,[cycleId]);if(!candidates.rowCount)throw new Error("NO_ELIGIBLE_SHARE");
    const winner=candidates.rows[randomInt(0,candidates.rows.length)];const n=(await client.query<{n:number}>("SELECT COALESCE(max(draw_number),0)+1 AS n FROM tontine.cycle_share_draws WHERE cycle_id=$1",[cycleId])).rows[0].n;
    const draw=(await client.query(`INSERT INTO tontine.cycle_share_draws(cycle_id,slot_id,draw_number,request_key,random_proof,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[cycleId,winner.id,n,requestKey,randomBytes(32).toString("hex"),admin.id])).rows[0];
    const award=(await client.query("INSERT INTO tontine.cycle_share_awards(cycle_id,slot_id,award_source,source_id) VALUES($1,$2,'DRAW',$3) RETURNING *",[cycleId,winner.id,draw.id])).rows[0];
    const remaining=(await client.query(`SELECT count(*)::int AS n FROM tontine.cycle_share_slots s JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id WHERE s.cycle_id=$1 AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id) AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type IN ('EXIT_REQUESTED','EXIT_AFTER_PAYOUT'))`,[cycleId]));
    if(remaining.rows[0].n===0)await client.query("UPDATE tontine.cycles SET status='COMPLETED',completed_at=now() WHERE id=$1 AND status='OPEN'",[cycleId]);
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'SHARE_DRAW_CREATED','CYCLE_SHARE_DRAW',$2,$3::jsonb)",[admin.id,draw.id,JSON.stringify({cycleId,slotId:winner.id,drawNumber:n,proof:draw.random_proof})]);
    const response={draw,award,remaining:remaining.rows[0].n,pool:await poolFor(client,cycleId)};
    await client.query("UPDATE tontine.operation_idempotency SET response=$2::jsonb WHERE request_key=$1 AND actor_id=$3",[requestKey,JSON.stringify(response),admin.id]);
    return {action,...response};
   }
   if(action==="manual_award"){
    const cycleId=uuid(body.cycleId),slotId=uuid(body.slotId),note=typeof body.note==="string"?body.note.slice(0,500):null;
    const cycle=(await client.query("SELECT id,status FROM tontine.cycles WHERE id=$1 AND group_id=$2 FOR UPDATE",[cycleId,group.id])).rows[0];if(!cycle||cycle.status!=="OPEN")throw new Error("OPEN_CYCLE_NOT_FOUND");
    const slot=await client.query("SELECT id FROM tontine.cycle_share_slots WHERE id=$1 AND cycle_id=$2 FOR UPDATE",[slotId,cycleId]);if(!slot.rowCount)throw new Error("SLOT_NOT_FOUND");
    const exiting=await client.query("SELECT id FROM tontine.cycle_share_exit_events WHERE slot_id=$1 AND event_type IN ('EXIT_REQUESTED','EXIT_AFTER_PAYOUT')",[slotId]);if(exiting.rowCount)throw new Error("SHARE_EXIT_PENDING");
    const awarded=await client.query("SELECT id FROM tontine.cycle_share_awards WHERE slot_id=$1",[slotId]);if(awarded.rowCount)throw new Error("SHARE_ALREADY_AWARDED");
    const row=(await client.query(`INSERT INTO tontine.cycle_share_manual_awards(cycle_id,slot_id,note,validated_by) VALUES($1,$2,$3,$4) RETURNING *`,[cycleId,slotId,note,admin.id])).rows[0];
    const award=(await client.query("INSERT INTO tontine.cycle_share_awards(cycle_id,slot_id,award_source,source_id) VALUES($1,$2,'MANUAL',$3) RETURNING *",[cycleId,slotId,row.id])).rows[0];
    const remaining=(await client.query(`SELECT count(*)::int AS n FROM tontine.cycle_share_slots s JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id WHERE s.cycle_id=$1 AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id) AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type IN ('EXIT_REQUESTED','EXIT_AFTER_PAYOUT'))`,[cycleId]));
    if(remaining.rows[0].n===0)await client.query("UPDATE tontine.cycles SET status='COMPLETED',completed_at=now() WHERE id=$1 AND status='OPEN'",[cycleId]);
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'SHARE_MANUAL_AWARD','CYCLE_SHARE_SLOT',$2,$3::jsonb)",[admin.id,slotId,JSON.stringify({cycleId,manualAwardId:row.id})]);return {action,manualAward:row,award,remaining:remaining.rows[0].n};
   }
   if(action==="allocate_contribution"){
    const contributionId=uuid(body.contributionId),cycleId=uuid(body.cycleId),slotId=uuid(body.slotId),value=amount(body.amount);
    const source=(await client.query<{amount:string;member_id:string;payment_date:string}>(`SELECT c.member_id,c.payment_date::text,(c.amount+COALESCE((SELECT sum(a.amount_delta) FROM tontine.contribution_adjustments a WHERE a.contribution_id=c.id),0))::text AS amount FROM tontine.contributions c WHERE c.id=$1 FOR UPDATE`,[contributionId])).rows[0];if(!source)throw new Error("SOURCE_NOT_FOUND");
    const cycle=await client.query<{id:string;started_at:string}>("SELECT id,started_at::date::text AS started_at FROM tontine.cycles WHERE id=$1 AND group_id=$2 AND status='OPEN' FOR UPDATE",[cycleId,group.id]);if(!cycle.rowCount)throw new Error("OPEN_CYCLE_NOT_FOUND");
    if(source.payment_date<cycle.rows[0].started_at)throw new Error("CONTRIBUTION_OUTSIDE_CYCLE");
    const slot=await client.query(`SELECT s.id,COALESCE((SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id ORDER BY t.created_at DESC LIMIT 1),s.membership_id) AS membership_id FROM tontine.cycle_share_slots s WHERE s.id=$1 AND s.cycle_id=$2 FOR UPDATE`,[slotId,cycleId]);if(!slot.rowCount)throw new Error("SLOT_NOT_FOUND");
    if(slot.rows[0].membership_id!==source.member_id)throw new Error("CONTRIBUTION_MEMBER_MISMATCH");
    const exitRequested=await client.query("SELECT id FROM tontine.cycle_share_exit_events WHERE slot_id=$1 AND event_type='EXIT_REQUESTED'",[slotId]);if(exitRequested.rowCount)throw new Error("SHARE_EXIT_PENDING");
    const used=(await client.query<{n:string}>("SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0)::text AS n FROM tontine.cycle_share_contribution_allocations a WHERE a.contribution_id=$1",[contributionId])).rows[0].n;
    if(BigInt(used)+BigInt(value)>BigInt(source.amount))throw new Error("ALLOCATION_EXCEEDS_CONTRIBUTION");
    const row=(await client.query("INSERT INTO tontine.cycle_share_contribution_allocations(contribution_id,cycle_id,slot_id,amount) VALUES($1,$2,$3,$4) RETURNING *",[contributionId,cycleId,slotId,value])).rows[0];
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'SHARE_CONTRIBUTION_ALLOCATED','CONTRIBUTION_ALLOCATION',$2,$3::jsonb)",[admin.id,row.id,JSON.stringify({contributionId,cycleId,slotId,amount:value})]);return {action,allocation:row};
   }
   if(action==="adjust_allocation"||action==="adjust_payout"){
    const sourceId=uuid(body.sourceId),deltaRaw=typeof body.amountDelta==="number"?String(body.amountDelta):typeof body.amountDelta==="string"?body.amountDelta.trim():"",reason=str(body.reason,1000);
    if(!/^-?\d{1,15}$/.test(deltaRaw)||BigInt(deltaRaw)===0n||reason.length<5)throw new Error("INVALID_ADJUSTMENT");
    const table=action==="adjust_allocation"?"cycle_share_allocation_adjustments":"cycle_share_payout_adjustments",fk=action==="adjust_allocation"?"allocation_id":"payout_id",sourceTable=action==="adjust_allocation"?"cycle_share_contribution_allocations":"cycle_share_payouts";
    const source=await client.query(`SELECT id FROM tontine.${sourceTable} WHERE id=$1 FOR UPDATE`,[sourceId]);if(!source.rowCount)throw new Error("SOURCE_NOT_FOUND");
    const row=(await client.query(`INSERT INTO tontine.${table}(${fk},amount_delta,reason,created_by) VALUES($1,$2,$3,$4) RETURNING *`,[sourceId,deltaRaw,reason,admin.id])).rows[0];
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'SHARE_LEDGER_ADJUSTMENT',$2,$3,$4::jsonb)",[admin.id,table,row.id,JSON.stringify({sourceId,amountDelta:deltaRaw,reason})]);return {action,adjustment:row};
   }
   if(action==="record_payout"){
    const awardId=uuid(body.awardId),value=amount(body.amount),method=str(body.method,40);const note=typeof body.note==="string"?body.note.slice(0,500):null;
    const award=(await client.query<{id:string;cycle_id:string;slot_id:string}>("SELECT id,cycle_id,slot_id FROM tontine.cycle_share_awards WHERE id=$1 FOR UPDATE",[awardId])).rows[0];if(!award)throw new Error("AWARD_NOT_FOUND");
    const enumCheck=await client.query("SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='tontine' AND t.typname='payment_method' AND e.enumlabel=$1",[method]);if(!enumCheck.rowCount)throw new Error("INVALID_METHOD");
    const pool=await poolFor(client,award.cycle_id);if(BigInt(value)>BigInt(pool.available))throw new Error("INSUFFICIENT_REAL_CASH");
    const row=(await client.query(`INSERT INTO tontine.cycle_share_payouts(cycle_id,slot_id,award_id,amount,method,note,validated_by) VALUES($1,$2,$3,$4,$5::tontine.payment_method,$6,$7) RETURNING *`,[award.cycle_id,award.slot_id,awardId,value,method,note,admin.id])).rows[0];
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'SHARE_PAYOUT_RECORDED','CYCLE_SHARE_PAYOUT',$2,$3::jsonb)",[admin.id,row.id,JSON.stringify({awardId,amount:value,method})]);return {action,payout:row,pool:await poolFor(client,award.cycle_id)};
   }
   if(action==="finalize_cycle"){
    const cycleId=uuid(body.cycleId);const c=(await client.query("SELECT id,status FROM tontine.cycles WHERE id=$1 AND group_id=$2 FOR UPDATE",[cycleId,group.id])).rows[0];if(!c||c.status!=="OPEN")throw new Error("OPEN_CYCLE_NOT_FOUND");
    const remaining=await client.query(`SELECT count(*)::int AS n FROM tontine.cycle_share_slots s JOIN tontine.memberships m ON m.id=s.membership_id JOIN tontine.users u ON u.id=m.user_id WHERE s.cycle_id=$1 AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_awards a WHERE a.slot_id=s.id) AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_exit_events e WHERE e.slot_id=s.id AND e.event_type IN ('EXIT_REQUESTED','EXIT_AFTER_PAYOUT'))`,[cycleId]);
    if(remaining.rows[0].n!==0)throw new Error("CYCLE_HAS_REMAINING_SHARES");
    const updated=(await client.query("UPDATE tontine.cycles SET status='COMPLETED',completed_at=now() WHERE id=$1 AND status='OPEN' RETURNING id,cycle_number,status,completed_at",[cycleId])).rows[0];
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'MULTI_SHARE_CYCLE_FINALIZED','CYCLE',$2,$3::jsonb)",[admin.id,cycleId,JSON.stringify({reason:"Toutes les parts ont été attribuées ou ont une sortie enregistrée"})]);return {action,cycle:updated};
   }
   if(action==="request_exit"){
    const cycleId=uuid(body.cycleId),slotId=uuid(body.slotId),reason=str(body.reason,1000);if(reason.length<5)throw new Error("INVALID_REASON");
    const slot=(await client.query<{id:string;share_unit_id:string;membership_id:string}>(`SELECT s.id,s.share_unit_id,COALESCE((SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id ORDER BY t.created_at DESC LIMIT 1),s.membership_id) AS membership_id FROM tontine.cycle_share_slots s WHERE s.id=$1 AND s.cycle_id=$2 FOR UPDATE`,[slotId,cycleId])).rows[0];if(!slot)throw new Error("SLOT_NOT_FOUND");
    const award=(await client.query<{id:string}>("SELECT id FROM tontine.cycle_share_awards WHERE slot_id=$1",[slotId])).rows[0]??null;
    const payout=await client.query("SELECT id FROM tontine.cycle_share_payouts WHERE slot_id=$1",[slotId]);
    const prior=await client.query(`SELECT id FROM tontine.cycle_share_exit_events e WHERE e.slot_id=$1 AND (e.event_type='EXIT_REQUESTED' OR (e.event_type='EXIT_AFTER_PAYOUT'
      AND NOT EXISTS(SELECT 1 FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=e.slot_id AND t.created_at>e.created_at)
      AND e.amount>COALESCE((SELECT sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)) FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=e.slot_id AND a.allocated_at>e.created_at),0)))`,[slotId]);if(prior.rowCount)throw new Error("EXIT_ALREADY_REQUESTED");
    const contributed=(await client.query<{n:string}>("SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0)::text AS n FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=$1",[slotId])).rows[0].n;
    const afterPayout=(payout.rowCount ?? 0) > 0;
    const outstandingRaw=typeof body.outstandingAmount==="number"?String(body.outstandingAmount):typeof body.outstandingAmount==="string"?body.outstandingAmount.trim():"";
    if(afterPayout&&!/^\d{1,15}$/.test(outstandingRaw))throw new Error("OUTSTANDING_REQUIRED");
    const e=(await client.query(`INSERT INTO tontine.cycle_share_exit_events(cycle_id,slot_id,event_type,amount,reason,recorded_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[cycleId,slotId,afterPayout?"EXIT_AFTER_PAYOUT":"EXIT_REQUESTED",afterPayout?outstandingRaw:contributed,reason,admin.id])).rows[0];
    if(!afterPayout){
      if(award)await client.query(`INSERT INTO tontine.cycle_share_exit_events(cycle_id,slot_id,event_type,amount,reason,reference_event_id,award_id,recorded_by) VALUES($1,$2,'AWARD_CANCELLED',0,$3,$4,$5,$6)`,[cycleId,slotId,`Annulation logique du tour non payé : ${reason}`,e.id,award.id,admin.id]);
      await client.query(`INSERT INTO tontine.cycle_share_exit_events(cycle_id,slot_id,event_type,amount,reason,reference_event_id,recorded_by) VALUES($1,$2,'REFUND_DUE',$3,$4,$5,$6)`,[cycleId,slotId,contributed,`Remboursement différé à la clôture : ${reason}`,e.id,admin.id]);
    }
    if(!afterPayout||BigInt(outstandingRaw)===0n){
      const base=(await client.query<{membership_id:string}>("SELECT membership_id FROM tontine.membership_share_units WHERE id=$1",[slot.share_unit_id])).rows[0];
      await client.query("INSERT INTO tontine.membership_share_unit_events(share_unit_id,event_type,reason,created_by) VALUES($1,'CLOSED',$2,$3)",[slot.share_unit_id,`Part clôturée : ${reason}`,admin.id]);
      if(base?.membership_id===slot.membership_id){
        const current=(await client.query<{share_count:number}>("SELECT COALESCE((SELECT share_count FROM tontine.membership_share_history WHERE membership_id=$1 AND effective_from<=CURRENT_DATE ORDER BY effective_from DESC,created_at DESC LIMIT 1),1)::int AS share_count",[base.membership_id])).rows[0];
        const nextCount=Math.max(0,Number(current.share_count)-1);
        await client.query("INSERT INTO tontine.membership_share_history(membership_id,share_count,effective_from,reason,created_by) VALUES($1,$2,CURRENT_DATE,$3,$4)",[base.membership_id,nextCount,`Réduction après clôture d’une part : ${reason}`,admin.id]);
        await client.query("INSERT INTO tontine.membership_cycle_waitlist(membership_id,requested_share_count,target_cycle_id,reason,created_by) VALUES($1,$2,$3,'SHARES_CHANGED',$4)",[base.membership_id,nextCount,cycleId,admin.id]);
      }
    }
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'SHARE_EXIT_REQUESTED','CYCLE_SHARE_SLOT',$2,$3::jsonb)",[admin.id,slotId,JSON.stringify({cycleId,actualContributions:contributed,outstandingObligation:afterPayout?outstandingRaw:"0",afterPayout,awardCancelled:Boolean(award&&!afterPayout),reason})]);return {action,exit:e,refundDue:afterPayout?"0":contributed,awardCancelled:Boolean(award&&!afterPayout)};
   }
   if(action==="settle_refund"){
    const dueId=uuid(body.refundDueId),value=amount(body.amount),method=str(body.method,40),reason=str(body.reason,1000);
    const due=(await client.query<{id:string;cycle_id:string;slot_id:string;amount:string}>("SELECT id,cycle_id,slot_id,amount::text FROM tontine.cycle_share_exit_events WHERE id=$1 AND event_type='REFUND_DUE' FOR UPDATE",[dueId])).rows[0];if(!due)throw new Error("REFUND_DUE_NOT_FOUND");
    const cyc=(await client.query("SELECT status FROM tontine.cycles WHERE id=$1 FOR UPDATE",[due.cycle_id])).rows[0];if(cyc?.status!=="COMPLETED")throw new Error("CYCLE_NOT_COMPLETED");
    const already=(await client.query<{n:string}>("SELECT COALESCE(sum(amount),0)::text AS n FROM tontine.cycle_share_exit_events WHERE reference_event_id=$1 AND event_type='REFUND_PAID'",[dueId])).rows[0].n;if(BigInt(already)+BigInt(value)>BigInt(due.amount))throw new Error("REFUND_EXCEEDS_DUE");
    const enumCheck=await client.query("SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='tontine' AND t.typname='payment_method' AND e.enumlabel=$1",[method]);if(!enumCheck.rowCount)throw new Error("INVALID_METHOD");
    const currentPool=await poolFor(client,due.cycle_id);
    const dueRemaining=BigInt(due.amount)-BigInt(already);
    const availableForThisRefund=BigInt(currentPool.available)+dueRemaining;
    if(BigInt(value)>availableForThisRefund)throw new Error("INSUFFICIENT_REAL_CASH");
    const paid=(await client.query(`INSERT INTO tontine.cycle_share_exit_events(cycle_id,slot_id,event_type,amount,method,reason,reference_event_id,recorded_by) VALUES($1,$2,'REFUND_PAID',$3,$4::tontine.payment_method,$5,$6,$7) RETURNING *`,[due.cycle_id,due.slot_id,value,method,reason,dueId,admin.id])).rows[0];
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'SHARE_REFUND_PAID','CYCLE_SHARE_EXIT_EVENT',$2,$3::jsonb)",[admin.id,paid.id,JSON.stringify({cycleId:due.cycle_id,slotId:due.slot_id,refundDueId:dueId,amount:value,method,reason})]);
    return {action,refund:paid,pool:await poolFor(client,due.cycle_id)};
   }
   if(action==="approve_transfer"){
    const cycleId=uuid(body.cycleId),slotId=uuid(body.slotId),to=uuid(body.toMembershipId),reason=str(body.reason,1000);if(reason.length<5)throw new Error("INVALID_INPUT");
    const slot=(await client.query<{membership_id:string;share_unit_id:string}>(`SELECT COALESCE((SELECT t.to_membership_id FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=s.id ORDER BY t.created_at DESC LIMIT 1),s.membership_id) AS membership_id,s.share_unit_id FROM tontine.cycle_share_slots s WHERE s.id=$1 AND s.cycle_id=$2 FOR UPDATE`,[slotId,cycleId])).rows[0];if(!slot)throw new Error("SLOT_NOT_FOUND");
    const hasPayout=await client.query("SELECT id FROM tontine.cycle_share_payouts WHERE slot_id=$1",[slotId]);if(!hasPayout.rowCount)throw new Error("TRANSFER_REQUIRES_ACTUAL_PAYOUT");
    const obligation=(await client.query<{amount:string;created_at:Date|string}>(`SELECT amount::text,created_at FROM (
      SELECT e.amount,e.created_at FROM tontine.cycle_share_exit_events e WHERE e.slot_id=$1 AND e.event_type='EXIT_AFTER_PAYOUT'
      UNION ALL SELECT t.outstanding_amount,t.created_at FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=$1
    ) obligations ORDER BY created_at DESC LIMIT 1`,[slotId])).rows[0];if(!obligation)throw new Error("OUTSTANDING_OBLIGATION_NOT_FOUND");
    const paidAfter=(await client.query<{n:string}>(`SELECT COALESCE(sum(a.amount+COALESCE((SELECT sum(x.amount_delta) FROM tontine.cycle_share_allocation_adjustments x WHERE x.allocation_id=a.id),0)),0)::text AS n FROM tontine.cycle_share_contribution_allocations a WHERE a.slot_id=$1 AND a.allocated_at>$2`,[slotId,obligation.created_at])).rows[0].n;
    const remaining=BigInt(obligation.amount)>BigInt(paidAfter)?BigInt(obligation.amount)-BigInt(paidAfter):0n;
    const outstanding=remaining.toString();
    const exitEvent=await client.query(`SELECT event_type FROM (
      SELECT 'EXIT_AFTER_PAYOUT'::text AS event_type,e.created_at FROM tontine.cycle_share_exit_events e WHERE e.slot_id=$1 AND e.event_type='EXIT_AFTER_PAYOUT'
      UNION ALL SELECT 'TRANSFER'::text AS event_type,t.created_at FROM tontine.cycle_share_transfer_events t WHERE t.slot_id=$1
    ) baselines ORDER BY created_at DESC LIMIT 1`,[slotId]);if(exitEvent.rows[0]?.event_type!=="EXIT_AFTER_PAYOUT")throw new Error("TRANSFER_REQUIRES_EXIT_REQUEST");
    const target=await client.query("SELECT id FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id WHERE m.id=$1 AND m.group_id=$2 AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE' AND u.role='MEMBER'",[to,group.id]);if(!target.rowCount)throw new Error("REPLACEMENT_NOT_ELIGIBLE");
    const base=(await client.query<{membership_id:string}>("SELECT membership_id FROM tontine.membership_share_units WHERE id=$1",[slot.share_unit_id])).rows[0];
    const tr=(await client.query(`INSERT INTO tontine.cycle_share_transfer_events(cycle_id,slot_id,from_membership_id,to_membership_id,outstanding_amount,reason,approved_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[cycleId,slotId,slot.membership_id,to,outstanding,reason,admin.id])).rows[0];
    if(base?.membership_id===slot.membership_id){
      const current=(await client.query<{share_count:number}>("SELECT COALESCE((SELECT share_count FROM tontine.membership_share_history WHERE membership_id=$1 AND effective_from<=CURRENT_DATE ORDER BY effective_from DESC,created_at DESC LIMIT 1),1)::int AS share_count",[base.membership_id])).rows[0];
      const nextCount=Math.max(0,Number(current.share_count)-1);
      await client.query("INSERT INTO tontine.membership_share_history(membership_id,share_count,effective_from,reason,created_by) VALUES($1,$2,CURRENT_DATE,$3,$4)",[base.membership_id,nextCount,`Transfert d’une part approuvé : ${reason}`,admin.id]);
      await client.query("INSERT INTO tontine.membership_cycle_waitlist(membership_id,requested_share_count,target_cycle_id,reason,created_by) VALUES($1,$2,$3,'SHARES_CHANGED',$4)",[base.membership_id,nextCount,cycleId,admin.id]);
    }
    await client.query("INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,'SHARE_TRANSFER_APPROVED','CYCLE_SHARE_SLOT',$2,$3::jsonb)",[admin.id,slotId,JSON.stringify({cycleId,toMembershipId:to,outstandingAmount:outstanding,reason})]);return {action,transfer:tr};
   }
   throw new Error("UNKNOWN_ACTION");
  });
  return NextResponse.json({ok:true,result});
 }catch(e){const m=e instanceof Error?e.message:"";const conflicts=["OPEN_CYCLE_EXISTS","OPEN_CYCLE_NOT_FOUND","NO_ELIGIBLE_SHARE","DUPLICATE_REQUEST","INSUFFICIENT_REAL_CASH","EXIT_ALREADY_REQUESTED","CYCLE_NOT_COMPLETED","REFUND_EXCEEDS_DUE","ALLOCATION_EXCEEDS_CONTRIBUTION","CONTRIBUTION_MEMBER_MISMATCH","SHARE_EXIT_PENDING","SHARE_ALREADY_AWARDED","CYCLE_TARIFF_ALREADY_LOCKED","CYCLE_ALREADY_STARTED","PREVIOUS_CYCLE_NOT_SETTLED","CYCLE_HAS_REMAINING_SHARES","TRANSFER_REQUIRES_ACTUAL_PAYOUT","TRANSFER_REQUIRES_EXIT_REQUEST","OUTSTANDING_OBLIGATION_NOT_FOUND","OUTSTANDING_REQUIRED","CYCLE_TARIFF_MISSING","ALLOCATION_ADJUSTMENT_NEGATIVE","ALLOCATION_ADJUSTMENT_EXCEEDS_CONTRIBUTION","ALLOCATION_ADJUSTMENT_BELOW_REFUND_DUE","ALLOCATION_ADJUSTMENT_EXCEEDS_AVAILABLE_CASH","PAYOUT_ADJUSTMENT_NEGATIVE","PAYOUT_ADJUSTMENT_EXCEEDS_REAL_CASH","CONTRIBUTION_OUTSIDE_CYCLE","SHARE_DRAW_CYCLE_NOT_READY","SHARE_DRAW_SLOT_NOT_ELIGIBLE","MANUAL_SHARE_CYCLE_NOT_OPEN","MANUAL_SHARE_SLOT_NOT_ELIGIBLE","SHARE_PAYOUT_EXCEEDS_REAL_CASH","REFUND_EXCEEDS_REAL_CASH","SHARE_TRANSFER_HOLDER_MISMATCH","EXIT_OBLIGATION_STILL_OPEN","CYCLE_TARIFF_LOCKED","REQUEST_IN_PROGRESS","IDEMPOTENCY_CONFLICT"];const missing=["SOURCE_NOT_FOUND","SLOT_NOT_FOUND","AWARD_NOT_FOUND","REFUND_DUE_NOT_FOUND"];const status=m==="UNAUTHORIZED"?403:conflicts.includes(m)?409:missing.includes(m)?404:m.startsWith("INVALID_")?400:500;console.error("[admin/cycle-shares]",m);return NextResponse.json({error:m==="UNAUTHORIZED"?"Accès administrateur requis":m==="INSUFFICIENT_REAL_CASH"?"La caisse réellement disponible est insuffisante.":m==="CYCLE_NOT_COMPLETED"?"Le remboursement est autorisé uniquement à la clôture du cycle.":m==="CYCLE_TARIFF_MISSING"?"Le tarif journalier de ce cycle n'est pas configuré.":m==="NO_ELIGIBLE_SHARE"?"Aucune part éligible restante.":m==="ALLOCATION_EXCEEDS_CONTRIBUTION"?"L'allocation dépasse le montant net réellement encaissé.":m==="OUTSTANDING_REQUIRED"?"Saisissez le solde restant dû après le ramassage effectivement payé.":m==="OPEN_CYCLE_EXISTS"?"Un cycle est déjà ouvert.":m==="PREVIOUS_CYCLE_NOT_SETTLED"?"Le cycle précédent doit être entièrement ramassé et tous les remboursements différés doivent être payés avant d’en ouvrir un nouveau.":"Opération impossible. Vérifiez les données et les journaux serveur."},{status});}
}
