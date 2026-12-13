import { NextRequest, NextResponse } from "next/server";
import { inTransaction } from "@/lib/db";
import { hashOtp } from "@/lib/password";
import { generateOtp } from "@/lib/otp";
import { requireAdmin } from "@/lib/session";
import { assertSameOrigin, keyedHash } from "@/lib/security";
import { enforceRateLimit, logSecurityEvent } from "@/lib/rate-limit";
import { createOtpSchema, phoneSchema } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let ip: string | null = null;
  let phone: string | undefined;
  let adminId: string | undefined;

  try {
    assertSameOrigin(request);
    const admin = await requireAdmin();
    adminId = admin.id;

    const body = createOtpSchema.parse(await request.json());
    // Zod has validated the input; keep a non-optional value for all business logic.
    const validatedPhone: string = body.phone;
    phone = validatedPhone;

    const limit = await enforceRateLimit(request, "adminOtp", { phone: validatedPhone, accountId: admin.id });
    ip = limit.ip;
    if (!limit.allowed) {
      await logSecurityEvent({
        event: "ADMIN_OTP_GENERATE", route: "/api/admin/otp", ip, phone,
        userId: admin.id, decision: "THROTTLED"
      });
      return NextResponse.json({ error: "Limite de génération atteinte." }, {
        status: 429, headers: { "Retry-After": String(limit.retryAfter) }
      });
    }

    const otp = generateOtp();
    const otpHash = await hashOtp(otp);
    await inTransaction(async client => {
      const existing = await client.query(
        "SELECT id FROM tontine.users WHERE phone = $1",
        [validatedPhone]
      );
      if (existing.rowCount) throw new Error("PHONE_ALREADY_REGISTERED");

      // Revoke all outstanding invitations for this phone, including expired ones,
      // because the partial unique index includes expired but unconsumed invitations.
      await client.query(
        `UPDATE tontine.otp_invitations
            SET revoked_at = now()
          WHERE phone = $1 AND consumed_at IS NULL AND revoked_at IS NULL`,
        [validatedPhone]
      );

      await client.query(
        `INSERT INTO tontine.otp_invitations(phone, otp_hash, created_by, expires_at)
         VALUES ($1, $2, $3, now() + interval '15 minutes')`,
        [validatedPhone, otpHash, admin.id]
      );
      await client.query(
        `INSERT INTO tontine.audit_logs(actor_id, action, entity_type, details)
         VALUES ($1, 'OTP_GENERATED', 'OTP_INVITATION', $2::jsonb)`,
        [admin.id, JSON.stringify({ phoneHash: keyedHash(validatedPhone, "audit-phone") })]
      );
    });

    await logSecurityEvent({
      event: "ADMIN_OTP_GENERATE", route: "/api/admin/otp", ip, phone,
      userId: admin.id, decision: "ALLOWED"
    });

    // Display exactly once to the authenticated administrator for manual delivery.
    return NextResponse.json({ ok: true, otp, expiresInSeconds: 900 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "ORIGIN_REJECTED") return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
    if (message === "APP_ORIGIN_MISCONFIGURED") {
      console.error("[security] APP_ORIGIN invalide dans la configuration serveur");
      return NextResponse.json({ error: "Configuration serveur invalide." }, { status: 500 });
    }
    if (message === "UNAUTHORIZED") return NextResponse.json({ error: "Accès administrateur requis" }, { status: 403 });
    if (message === "PHONE_ALREADY_REGISTERED") return NextResponse.json({ error: "Ce numéro possède déjà un compte." }, { status: 409 });
    if (message === "CLIENT_IP_UNAVAILABLE") return NextResponse.json({ error: "Configuration réseau incomplète" }, { status: 503 });
    return NextResponse.json({ error: "Génération impossible" }, { status: 400 });
  }
}


export async function DELETE(request: NextRequest) {
  let ip: string | null = null;
  let phone: string | undefined;
  try {
    assertSameOrigin(request);
    const admin = await requireAdmin();
    const body = await request.json();
    const validatedPhone: string = phoneSchema.parse(body.phone);
    phone = validatedPhone;

    const limit = await enforceRateLimit(request, "adminOtp", { phone: validatedPhone, accountId: admin.id });
    ip = limit.ip;
    if (!limit.allowed) {
      await logSecurityEvent({ event: "ADMIN_OTP_REVOKE", route: "/api/admin/otp", ip, phone, userId: admin.id, decision: "THROTTLED" });
      return NextResponse.json({ error: "Limite atteinte." }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
    }

    const revoked = await inTransaction(async client => {
      const result = await client.query(
        `UPDATE tontine.otp_invitations
            SET revoked_at = now()
          WHERE phone = $1 AND consumed_at IS NULL AND revoked_at IS NULL
          RETURNING id`,
        [validatedPhone]
      );
      await client.query(
        `INSERT INTO tontine.audit_logs(actor_id, action, entity_type, details)
         VALUES ($1, 'OTP_REVOKED', 'OTP_INVITATION', $2::jsonb)`,
        [admin.id, JSON.stringify({ phoneHash: keyedHash(validatedPhone, "audit-phone"), revokedCount: result.rowCount ?? 0 })]
      );
      return result.rowCount ?? 0;
    });

    await logSecurityEvent({ event: "ADMIN_OTP_REVOKE", route: "/api/admin/otp", ip, phone, userId: admin.id, decision: "ALLOWED" });
    return NextResponse.json({ ok: true, revokedCount: revoked });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "ORIGIN_REJECTED") return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
    if (message === "APP_ORIGIN_MISCONFIGURED") {
      console.error("[security] APP_ORIGIN invalide dans la configuration serveur");
      return NextResponse.json({ error: "Configuration serveur invalide." }, { status: 500 });
    }
    if (message === "UNAUTHORIZED") return NextResponse.json({ error: "Accès administrateur requis" }, { status: 403 });
    if (message === "CLIENT_IP_UNAVAILABLE") return NextResponse.json({ error: "Configuration réseau incomplète" }, { status: 503 });
    return NextResponse.json({ error: "Révocation impossible" }, { status: 400 });
  }
}
