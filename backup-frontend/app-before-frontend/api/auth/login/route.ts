import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password";
import { createSession } from "@/lib/session";
import { assertSameOrigin } from "@/lib/security";
import { enforceRateLimit, logSecurityEvent } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";

export const runtime = "nodejs";

const dummyHashPromise = hashPassword("not-a-real-user-password-constant");

export async function POST(request: NextRequest) {
  let ip: string | null = null;
  let phone: string | undefined;

  try {
    assertSameOrigin(request);
    const body = loginSchema.parse(await request.json());
    phone = body.phone;

    const limit = await enforceRateLimit(request, "login", { phone });
    ip = limit.ip;
    if (!limit.allowed) {
      await logSecurityEvent({ event: "LOGIN", route: "/api/auth/login", ip, phone, decision: "THROTTLED" });
      return NextResponse.json({ error: "Trop de tentatives. Réessayez plus tard." }, {
        status: 429, headers: { "Retry-After": String(limit.retryAfter) }
      });
    }

    const result = await query<{
      id: string; password_hash: string; status: string;
    }>(
      "SELECT id, password_hash, status FROM tontine.users WHERE phone = $1 LIMIT 1",
      [phone]
    );
    const account = result.rows[0];
    const passwordHash = account?.password_hash ?? await dummyHashPromise;
    const valid = await verifyPassword(passwordHash, body.password);

    if (!account || !valid || account.status !== "ACTIVE") {
      await logSecurityEvent({
        event: "LOGIN", route: "/api/auth/login", ip, phone,
        userId: account?.id, decision: "DENIED"
      });
      return NextResponse.json({ error: "Téléphone ou mot de passe incorrect." }, { status: 401 });
    }

    await createSession(account.id);
    await logSecurityEvent({
      event: "LOGIN", route: "/api/auth/login", ip, phone,
      userId: account.id, decision: "ALLOWED"
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "ORIGIN_REJECTED") return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
    if (message === "CLIENT_IP_UNAVAILABLE") return NextResponse.json({ error: "Configuration réseau incomplète" }, { status: 503 });
    return NextResponse.json({ error: "Requête invalide ou service indisponible" }, { status: 400 });
  }
}
