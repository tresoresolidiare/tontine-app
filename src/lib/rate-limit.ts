import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getClientIp, keyedHash } from "@/lib/security";

type Scope = "IP" | "PHONE" | "ACCOUNT" | "IP_PHONE";
type WindowKind = "MINUTE" | "HOUR";
type Rule = { scope: Scope; value: string; window: WindowKind; max: number };

export type RatePolicy = {
  event: string;
  rules: (context: { ip: string | null; phone?: string; accountId?: string }) => Rule[];
};

const policies = {
  login: {
    event: "LOGIN",
    rules: ({ ip, phone }) => [
      ...(ip ? [
        { scope: "IP", value: ip, window: "MINUTE", max: 10 },
        { scope: "IP", value: ip, window: "HOUR", max: 60 }
      ] as Rule[] : []),
      ...(phone ? [
        { scope: "PHONE", value: phone, window: "MINUTE", max: 5 },
        { scope: "PHONE", value: phone, window: "HOUR", max: 25 }
      ] as Rule[] : [])
    ]
  },
  register: {
    event: "REGISTER",
    rules: ({ ip, phone }) => [
      ...(ip ? [
        { scope: "IP", value: ip, window: "MINUTE", max: 5 },
        { scope: "IP", value: ip, window: "HOUR", max: 20 }
      ] as Rule[] : []),
      ...(phone ? [
        { scope: "PHONE", value: phone, window: "MINUTE", max: 2 },
        { scope: "PHONE", value: phone, window: "HOUR", max: 5 }
      ] as Rule[] : [])
    ]
  },
  adminOtp: {
    event: "ADMIN_OTP_GENERATE",
    rules: ({ ip, phone, accountId }) => [
      ...(ip ? [
        { scope: "IP", value: ip, window: "MINUTE", max: 5 },
        { scope: "IP", value: ip, window: "HOUR", max: 30 }
      ] as Rule[] : []),
      ...(accountId ? [
        { scope: "ACCOUNT", value: accountId, window: "MINUTE", max: 3 },
        { scope: "ACCOUNT", value: accountId, window: "HOUR", max: 15 }
      ] as Rule[] : []),
      ...(phone ? [
        { scope: "PHONE", value: phone, window: "MINUTE", max: 2 },
        { scope: "PHONE", value: phone, window: "HOUR", max: 5 }
      ] as Rule[] : [])
    ]
  }
} satisfies Record<string, RatePolicy>;

export type PolicyName = keyof typeof policies;

async function consume(rule: Rule): Promise<{ allowed: boolean; resetAt: Date }> {
  const seconds = rule.window === "MINUTE" ? 60 : 3600;
  // These values are selected from a closed server-side union, never from request input.
  // Keep $3 exclusively for the window_kind column: PostgreSQL may infer that
  // parameter as an enum, so applying lower($3) elsewhere causes SQLSTATE 42P08.
  const truncationUnit = rule.window === "MINUTE" ? "minute" : "hour";
  const identifierHash = keyedHash(rule.value, `rate:${rule.scope}`);
  const result = await query<{
    hit_count: number;
    window_started_at: Date;
  }>(
    `INSERT INTO tontine.rate_limit_buckets
       (scope, identifier_hash, window_kind, window_started_at, hit_count, expires_at)
     VALUES (
       $1, $2, $3,
       date_trunc('${truncationUnit}', now()),
       1,
       date_trunc('${truncationUnit}', now()) + ($4::integer * interval '1 second') + interval '1 hour'
     )
     ON CONFLICT (scope, identifier_hash, window_kind, window_started_at)
     DO UPDATE SET hit_count = tontine.rate_limit_buckets.hit_count + 1
     RETURNING hit_count, window_started_at`,
    [rule.scope, identifierHash, rule.window, seconds]
  );

  const row = result.rows[0];
  const resetAt = new Date(new Date(row.window_started_at).getTime() + seconds * 1000);
  return { allowed: Number(row.hit_count) <= rule.max, resetAt };
}

export async function enforceRateLimit(
  request: NextRequest,
  policyName: PolicyName,
  identifiers: { phone?: string; accountId?: string } = {}
): Promise<{ allowed: boolean; ip: string | null; retryAfter: number }> {
  const ip = getClientIp(request);
  const policy = policies[policyName];

  // In production, do not silently skip IP controls when the trusted proxy is misconfigured.
  if (process.env.NODE_ENV === "production" && !ip) {
    throw new Error("CLIENT_IP_UNAVAILABLE: Vercel client-IP headers are missing/invalid, or trusted proxy configuration is incomplete");
  }

  const rules = policy.rules({ ip, ...identifiers });
  let allowed = true;
  let latestReset = Date.now();

  for (const rule of rules) {
    const result = await consume(rule);
    if (!result.allowed) allowed = false;
    latestReset = Math.max(latestReset, result.resetAt.getTime());
  }

  return {
    allowed,
    ip,
    retryAfter: Math.max(1, Math.ceil((latestReset - Date.now()) / 1000))
  };
}

export async function logSecurityEvent(input: {
  event: string;
  route: string;
  ip: string | null;
  phone?: string;
  userId?: string;
  decision: "ALLOWED" | "DENIED" | "THROTTLED";
  details?: Record<string, unknown>;
}): Promise<void> {
  await query(
    `INSERT INTO tontine.security_events
      (event_type, route, ip_address, phone_hash, user_id, decision, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      input.event,
      input.route,
      input.ip,
      input.phone ? keyedHash(input.phone, "security-phone") : null,
      input.userId ?? null,
      input.decision,
      JSON.stringify(input.details ?? {})
    ]
  );
}
