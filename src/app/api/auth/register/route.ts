import { NextRequest, NextResponse } from "next/server";
import { inTransaction } from "@/lib/db";
import { hashPassword, verifyOtp } from "@/lib/password";
import { createSession } from "@/lib/session";
import { assertSameOrigin, keyedHash } from "@/lib/security";
import { enforceRateLimit, logSecurityEvent } from "@/lib/rate-limit";
import { registerSchema } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let phone: string | undefined;
  let ip: string | null = null;

  try {
    assertSameOrigin(request);
    const body = registerSchema.parse(await request.json());
    // The schema guarantees a string; keep that guarantee explicit for TypeScript.
    const validatedPhone: string = body.phone;
    phone = validatedPhone;

    const limit = await enforceRateLimit(request, "register", { phone: validatedPhone });
    ip = limit.ip;
    if (!limit.allowed) {
      await logSecurityEvent({ event: "REGISTER", route: "/api/auth/register", ip, phone, decision: "THROTTLED" });
      return NextResponse.json({ error: "Trop de tentatives. Réessayez plus tard." }, {
        status: 429, headers: { "Retry-After": String(limit.retryAfter) }
      });
    }

    const passwordHash = await hashPassword(body.password);
    const userId = await inTransaction(async client => {
      const existing = await client.query(
        "SELECT id FROM tontine.users WHERE phone = $1 FOR UPDATE",
        [validatedPhone]
      );
      if (existing.rowCount) throw new Error("REGISTRATION_UNAVAILABLE");

      const invitations = await client.query(
        `SELECT id, otp_hash FROM tontine.otp_invitations
          WHERE phone = $1 AND consumed_at IS NULL AND revoked_at IS NULL
            AND expires_at > now()
          ORDER BY created_at DESC
          LIMIT 1 FOR UPDATE`,
        [validatedPhone]
      );
      const invitation = invitations.rows[0];
      if (!invitation || !(await verifyOtp(invitation.otp_hash, body.otp))) {
        throw new Error("INVALID_INVITATION");
      }

      const group = await client.query("SELECT id FROM tontine.groups WHERE singleton_key = 1");
      if (group.rowCount !== 1) throw new Error("GROUP_CONFIGURATION_ERROR");

      const inserted = await client.query(
        `INSERT INTO tontine.users(phone, whatsapp_name, password_hash, role, status)
         VALUES ($1, $2, $3, 'MEMBER', 'ACTIVE')
         RETURNING id`,
        [validatedPhone, body.whatsappName, passwordHash]
      );
      const id = inserted.rows[0].id as string;

      const membershipInserted = await client.query(
        "INSERT INTO tontine.memberships(group_id, user_id) VALUES ($1, $2) RETURNING id",
        [group.rows[0].id, id]
      );
      // Inscription pendant un cycle ouvert : entrée en attente du cycle suivant.
      const openCycle = await client.query(
        "SELECT id FROM tontine.cycles WHERE group_id=$1 AND status='OPEN' ORDER BY cycle_number DESC LIMIT 1 FOR UPDATE",
        [group.rows[0].id]
      );
      if (openCycle.rowCount) {
        await client.query(
          `INSERT INTO tontine.membership_cycle_waitlist(membership_id,requested_share_count,target_cycle_id,reason)
           VALUES($1,1,$2,'NEW_REGISTRATION')`,
          [membershipInserted.rows[0].id, openCycle.rows[0].id]
        );
      }
      await client.query(
        "UPDATE tontine.otp_invitations SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL",
        [invitation.id]
      );
      await client.query(
        `INSERT INTO tontine.audit_logs(actor_id, action, entity_type, entity_id, details)
         VALUES ($1, 'MEMBER_REGISTERED', 'USER', $1, $2::jsonb)`,
        [id, JSON.stringify({ phoneHash: keyedHash(validatedPhone, "audit-phone"), whatsappName: body.whatsappName })]
      );
      return id;
    });

    await createSession(userId);
    await logSecurityEvent({ event: "REGISTER", route: "/api/auth/register", ip, phone, userId, decision: "ALLOWED" });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "ORIGIN_REJECTED") return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
    if (message === "APP_ORIGIN_MISCONFIGURED") {
      console.error("[security] APP_ORIGIN invalide dans la configuration serveur");
      return NextResponse.json({ error: "Configuration serveur invalide." }, { status: 500 });
    }
    if (message === "CLIENT_IP_UNAVAILABLE") return NextResponse.json({ error: "Configuration réseau incomplète" }, { status: 503 });
    if (message === "INVALID_INVITATION" || message === "REGISTRATION_UNAVAILABLE") {
      return NextResponse.json({ error: "Inscription impossible. Vérifiez le numéro et le code reçu." }, { status: 400 });
    }
    if (message === "GROUP_CONFIGURATION_ERROR") return NextResponse.json({ error: "Configuration du groupe indisponible" }, { status: 503 });
    return NextResponse.json({ error: "Données invalides ou service indisponible" }, { status: 400 });
  }
}
