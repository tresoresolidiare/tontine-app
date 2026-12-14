import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password";
import { createSession } from "@/lib/session";
import { assertSameOrigin } from "@/lib/security";
import { enforceRateLimit, logSecurityEvent } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";

export const runtime = "nodejs";

const INVALID_CREDENTIALS = "Numéro ou mot de passe incorrect";
const dummyHashPromise = hashPassword("not-a-real-user-password-constant");

type LoginAccount = {
  id: string;
  password_hash: string;
  status: string;
};

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as { code?: unknown; message?: unknown };
  if (typeof candidate.code === "string") return candidate.code;
  if (typeof candidate.message === "string") return candidate.message;
  return undefined;
}

function configuredAdminLoginId(): string | null {
  const value = process.env.ADMIN_LOGIN_ID?.trim();
  return value && /^\d{3}$/.test(value) ? value : null;
}

/**
 * E.164 is preferred. Local 8–10 digit numbers are normalized only when the
 * deployment explicitly configures DEFAULT_PHONE_COUNTRY_CODE.
 */
function normalizeMemberPhone(identifier: string): string | null {
  if (/^\+[1-9]\d{7,14}$/.test(identifier)) return identifier;

  if (/^\d{8,10}$/.test(identifier)) {
    const countryCode = process.env.DEFAULT_PHONE_COUNTRY_CODE?.trim().replace(/^\+/, "");
    if (countryCode && /^\d{1,3}$/.test(countryCode)) {
      return `+${countryCode}${identifier}`;
    }
    return identifier;
  }

  return null;
}

export async function POST(request: NextRequest) {
  const requestId = randomUUID();
  let stage = "origin";
  let ip: string | null = null;
  let auditIdentifier: string | undefined;

  try {
    assertSameOrigin(request);

    stage = "json";
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: INVALID_CREDENTIALS, requestId }, { status: 401 });
    }

    stage = "validation";
    const parsed = loginSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: INVALID_CREDENTIALS, requestId }, { status: 401 });
    }

    const body = parsed.data;
    const identifier = (body.identifier ?? body.phone ?? "").trim();
    const isThreeDigitIdentifier = /^\d{3}$/.test(identifier);

    // This value exists only in the server environment; never expose it to the UI.
    const adminLoginId = configuredAdminLoginId();
    const isConfiguredAdminIdentifier =
      isThreeDigitIdentifier && adminLoginId !== null && identifier === adminLoginId;

    const memberPhone = isThreeDigitIdentifier ? null : normalizeMemberPhone(identifier);
    auditIdentifier = isConfiguredAdminIdentifier
      ? `admin-login:${identifier}`
      : memberPhone ?? `invalid-login:${identifier.slice(0, 32)}`;

    stage = "rate_limit";
    const limit = await enforceRateLimit(request, "login", { phone: auditIdentifier });
    ip = limit.ip;
    if (!limit.allowed) {
      stage = "audit_throttled";
      await logSecurityEvent({
        event: "LOGIN",
        route: "/api/auth/login",
        ip,
        phone: auditIdentifier,
        decision: "THROTTLED"
      });
      return NextResponse.json(
        { error: "Trop de tentatives. Réessayez plus tard.", requestId },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }
      );
    }

    let account: LoginAccount | undefined;

    stage = "database_lookup";
    if (isThreeDigitIdentifier) {
      // Run the same admin lookup for every 3-digit input, including incorrect
      // identifiers, to reduce timing differences. Only the configured value
      // is allowed to select the returned account.
      const result = await query<LoginAccount>(
        `SELECT id, password_hash, status
           FROM tontine.users
          WHERE role = 'ADMIN'
          LIMIT 2`,
        []
      );
      if (isConfiguredAdminIdentifier && result.rows.length === 1) {
        account = result.rows[0];
      }
    } else if (memberPhone) {
      // Admin accounts are never selected by their ordinary telephone number.
      const result = await query<LoginAccount>(
        `SELECT id, password_hash, status
           FROM tontine.users
          WHERE phone = $1
            AND role = 'MEMBER'
          LIMIT 1`,
        [memberPhone]
      );
      account = result.rows[0];
    }

    stage = "password_verification";
    const passwordHash = account?.password_hash ?? await dummyHashPromise;
    const passwordValid = await verifyPassword(passwordHash, body.password);

    if (!account || !passwordValid || account.status !== "ACTIVE") {
      stage = "audit_denied";
      await logSecurityEvent({
        event: "LOGIN",
        route: "/api/auth/login",
        ip,
        phone: auditIdentifier,
        userId: account?.id,
        decision: "DENIED"
      });
      return NextResponse.json(
        { error: INVALID_CREDENTIALS, requestId },
        { status: 401 }
      );
    }

    stage = "session_creation";
    await createSession(account.id);

    stage = "audit_allowed";
    await logSecurityEvent({
      event: "LOGIN",
      route: "/api/auth/login",
      ip,
      phone: auditIdentifier,
      userId: account.id,
      decision: "ALLOWED",
      details: {
        loginKind: isConfiguredAdminIdentifier ? "ADMIN_IDENTIFIER" : "MEMBER_PHONE"
      }
    });

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    const code = errorCode(error);

    if (code === "ORIGIN_REJECTED") {
      return NextResponse.json({ error: "Origine refusée.", requestId }, { status: 403 });
    }
    if (code === "APP_ORIGIN_MISCONFIGURED") {
      console.error("[auth/login] Configuration APP_ORIGIN invalide", { requestId, stage });
      return NextResponse.json({ error: "Configuration serveur invalide.", requestId }, { status: 500 });
    }
    if (code?.startsWith("CLIENT_IP_UNAVAILABLE")) {
      console.error("[auth/login] Adresse IP client indisponible", { requestId, stage });
      return NextResponse.json({ error: "Configuration réseau incomplète.", requestId }, { status: 503 });
    }

    console.error("[auth/login] Échec inattendu", {
      requestId,
      stage,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorCode: code
    });
    return NextResponse.json(
      { error: "Une erreur interne empêche la connexion.", requestId },
      { status: 500 }
    );
  }
}
