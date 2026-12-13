import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password";
import { createSession } from "@/lib/session";
import { assertSameOrigin } from "@/lib/security";
import { enforceRateLimit, logSecurityEvent } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";

export const runtime = "nodejs";

// A valid scrypt hash is used to reduce the timing difference for unknown phones.
const dummyHashPromise = hashPassword("not-a-real-user-password-constant");

type LoginAccount = {
  id: string;
  password_hash: string;
  status: string;
};

function validationMessage(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Données de connexion invalides.";
  const field = issue.path.length ? issue.path.join(".") : "requête";
  return `${field} : ${issue.message}`;
}

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as { code?: unknown; message?: unknown };
  if (typeof candidate.code === "string") return candidate.code;
  if (typeof candidate.message === "string") return candidate.message;
  return undefined;
}

export async function POST(request: NextRequest) {
  const requestId = randomUUID();
  let stage = "origin";
  let ip: string | null = null;
  let phone: string | undefined;

  try {
    assertSameOrigin(request);

    stage = "json";
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Corps JSON invalide. Envoyez un objet JSON avec phone et password.", requestId },
        { status: 400 }
      );
    }

    stage = "validation";
    const parsed = loginSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: validationMessage(parsed.error), fields: parsed.error.flatten().fieldErrors, requestId },
        { status: 400 }
      );
    }
    const body = parsed.data;
    phone = body.phone;

    stage = "rate_limit";
    const limit = await enforceRateLimit(request, "login", { phone });
    ip = limit.ip;
    if (!limit.allowed) {
      // Audit the throttle decision. If the audit write fails, fail closed with 500.
      stage = "audit_throttled";
      await logSecurityEvent({
        event: "LOGIN", route: "/api/auth/login", ip, phone, decision: "THROTTLED"
      });
      return NextResponse.json(
        { error: "Trop de tentatives. Réessayez plus tard.", requestId },
        { status:  429, headers: { "Retry-After": String(limit.retryAfter) } }
      );
    }

    stage = "database_lookup";
    const result = await query<LoginAccount>(
      "SELECT id, password_hash, status FROM tontine.users WHERE phone = $1 LIMIT 1",
      [phone]
    );
    const account = result.rows[0];

    stage = "password_verification";
    const passwordHash = account?.password_hash ?? await dummyHashPromise;
    const valid = await verifyPassword(passwordHash, body.password);

    if (!account || !valid || account.status !== "ACTIVE") {
      stage = "audit_denied";
      await logSecurityEvent({
        event: "LOGIN", route: "/api/auth/login", ip, phone,
        userId: account?.id, decision: "DENIED"
      });
      return NextResponse.json(
        { error: "Téléphone ou mot de passe incorrect.", requestId },
        { status: 401 }
      );
    }

    stage = "session_creation";
    await createSession(account.id);

    stage = "audit_allowed";
    await logSecurityEvent({
      event: "LOGIN", route: "/api/auth/login", ip, phone,
      userId: account.id, decision: "ALLOWED"
    });

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    const code = errorCode(error);

    if (code === "ORIGIN_REJECTED") {
      return NextResponse.json({ error: "Origine refusée.", requestId }, { status: 403 });
    }
    if (code === "APP_ORIGIN_MISCONFIGURED") {
      console.error("[auth/login] Configuration APP_ORIGIN invalide", { requestId, stage });
      return NextResponse.json({ error: "Configuration serveur invalide.", requestId }, { status: 500 });
    }
    // Rate limiting is fail-closed in production: never continue password
    // verification when the hosting platform/proxy did not provide a valid IP.
    if (code?.startsWith("CLIENT_IP_UNAVAILABLE")) {
      console.error("[auth/login] Adresse IP client indisponible", {
        requestId,
        stage,
        hosting: process.env.VERCEL === "1" ? "vercel" : "custom-proxy"
      });
      return NextResponse.json({ error: "Configuration réseau incomplète.", requestId }, { status: 503 });
    }

    // Keep the detailed error only in the server terminal. Never return SQL,
    // credentials, hashes, stack traces, or raw phone numbers to the browser.
    console.error("[auth/login] Échec inattendu", {
      requestId,
      stage,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorCode: code,
      message
    });
    return NextResponse.json(
      { error: "Une erreur interne empêche la connexion.", requestId, stage },
      { status: 500 }
    );
  }
}
