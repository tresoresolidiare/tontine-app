import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { assertSameOrigin } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Session requise" }, { status: 401 });
    if (user.role === "ADMIN") return NextResponse.json({ error: "Présence réservée aux membres" }, { status: 403 });
    const membership = await query<{id:string}>(`SELECT m.id FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
      WHERE m.user_id=$1 AND m.suspended_at IS NULL AND m.archived_at IS NULL AND u.status='ACTIVE' AND u.role='MEMBER' LIMIT 1`,[user.id]);
    if (!membership.rowCount) return NextResponse.json({ error: "Membre inactif" }, { status: 403 });
    await query(`INSERT INTO tontine.member_presence(membership_id,last_seen_at) VALUES($1,now())
      ON CONFLICT(membership_id) DO UPDATE SET last_seen_at=EXCLUDED.last_seen_at`,[membership.rows[0].id]);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message=error instanceof Error?error.message:"";
    return NextResponse.json({error:message==="UNAUTHORIZED"?"Session requise":"Présence non actualisée"},{status:message==="UNAUTHORIZED"?401:503});
  }
}
