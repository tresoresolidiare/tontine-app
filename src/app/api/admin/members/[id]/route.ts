import { NextRequest, NextResponse } from "next/server";
import { inTransaction } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { assertSameOrigin } from "@/lib/security";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Context) {
  try {
    assertSameOrigin(request);
    const admin = await requireAdmin();
    const { id } = await context.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return NextResponse.json({ error: "Identifiant membre invalide" }, { status: 400 });
    }
    const body = await request.json() as { action?: string };
    if (body.action !== "suspend" && body.action !== "archive") {
      return NextResponse.json({ error: "Action non autorisée" }, { status: 400 });
    }
    const member = await inTransaction(async client => {
      const found = await client.query<{ user_id: string; status: string }>(
        `SELECT m.user_id,u.status FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
          WHERE m.id=$1 FOR UPDATE OF m,u`, [id]
      );
      if (!found.rowCount) throw new Error("MEMBER_NOT_FOUND");
      const row = found.rows[0];
      if (row.status === "ARCHIVED") throw new Error("ALREADY_ARCHIVED");
      if (body.action === "suspend") {
        await client.query("UPDATE tontine.users SET status='SUSPENDED',updated_at=now() WHERE id=$1 AND role='MEMBER'", [row.user_id]);
        await client.query("UPDATE tontine.memberships SET suspended_at=COALESCE(suspended_at,now()) WHERE id=$1", [id]);
      } else {
        await client.query("UPDATE tontine.users SET status='ARCHIVED',updated_at=now() WHERE id=$1 AND role='MEMBER'", [row.user_id]);
        await client.query("UPDATE tontine.memberships SET archived_at=COALESCE(archived_at,now()),suspended_at=COALESCE(suspended_at,now()) WHERE id=$1", [id]);
      }
      await client.query(
        `INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details)
         VALUES($1,$2,'MEMBERSHIP',$3,$4::jsonb)`,
        [admin.id, body.action === "suspend" ? "MEMBER_SUSPENDED" : "MEMBER_ARCHIVED", id, JSON.stringify({ userId: row.user_id })]
      );
      return { id, status: body.action === "suspend" ? "SUSPENDED" : "ARCHIVED" };
    });
    return NextResponse.json({ ok: true, member });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message === "UNAUTHORIZED" ? 403 : message === "MEMBER_NOT_FOUND" ? 404 : message === "ALREADY_ARCHIVED" ? 409 : 500;
    return NextResponse.json({ error: message === "UNAUTHORIZED" ? "Accès administrateur requis" : message === "MEMBER_NOT_FOUND" ? "Membre introuvable" : message === "ALREADY_ARCHIVED" ? "Membre déjà archivé" : "Modification du membre impossible" }, { status });
  }
}
