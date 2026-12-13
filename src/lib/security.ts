import { createHmac, createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { NextRequest } from "next/server";

/**
 * Read and validate a cryptographic secret once at server startup.
 * Buffer.byteLength checks UTF-8 bytes (not JavaScript character count).
 */
function requireSecret(name: "RATE_LIMIT_HMAC_KEY" | "SESSION_PEPPER"): string {
  const value = process.env[name];

  if (typeof value !== "string" || Buffer.byteLength(value, "utf8") < 32) {
    throw new Error(`${name} must contain at least 32 bytes`);
  }

  return value;
}

const hmacKey: string = requireSecret("RATE_LIMIT_HMAC_KEY");
const sessionPepper: string = requireSecret("SESSION_PEPPER");

export function keyedHash(value: string, purpose: string): string {
  return createHmac("sha256", hmacKey).update(`${purpose}:${value}`).digest("hex");
}

export function hashSessionToken(token: string): string {
  return createHmac("sha256", sessionPepper).update(token).digest("hex");
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Parse a single IP literal. Deliberately rejects ports, bracket notation,
 * comma-separated chains and arbitrary text: these headers are expected to
 * contain an IP literal, not an address supplied by an untrusted client.
 */
function parseSingleIp(value: string | null): string | null {
  if (value === null) return null;
  const candidate = value.trim();
  if (!candidate || candidate.includes(",") || isIP(candidate) === 0) return null;
  return candidate;
}

/**
 * Vercel's edge overwrites X-Forwarded-For with the public client IP and also
 * exposes that value as x-real-ip / x-vercel-forwarded-for. These are single
 * IP values in a normal Vercel deployment, not a proxy chain to be indexed.
 * TRUSTED_PROXY_HOPS therefore MUST NOT be subtracted on Vercel.
 *
 * Prefer x-vercel-forwarded-for because Vercel documents it as the preserved
 * value when an additional proxy may overwrite x-forwarded-for. Fall back to
 * x-real-ip and then x-forwarded-for for deployments where one alias is absent.
 * If the first present header is malformed, fail closed instead of trusting a
 * lower-priority header that could disagree.
 */
function getVercelClientIp(request: NextRequest): string | null {
  const names = [
    "x-vercel-forwarded-for",
    "x-real-ip",
    "x-forwarded-for"
  ];

  for (const name of names) {
    const value = request.headers.get(name);
    if (value !== null) return parseSingleIp(value);
  }

  return null;
}

/**
 * Resolve the client IP using only a hosting platform's trusted proxy data.
 *
 * On Vercel, VERCEL=1 is a platform-provided runtime variable. Vercel has
 * already resolved the client IP at its edge, so the value is read as a single
 * address and TRUSTED_PROXY_HOPS is ignored.
 *
 * On other hosts, TRUSTED_PROXY_HOPS is the number of trusted proxies that
 * append their observed peer address to the RIGHT of X-Forwarded-For. The
 * address immediately to the left of those trusted hops is selected. Thus a
 * single trusted proxy normally yields the rightmost XFF value (index length-1).
 * The origin must not be publicly reachable around those trusted proxies.
 */
export function getClientIp(request: NextRequest): string | null {
  if (process.env.VERCEL === "1") {
    return getVercelClientIp(request);
  }

  const rawHops = process.env.TRUSTED_PROXY_HOPS ?? "0";
  if (!/^(0|[1-9]\d*)$/.test(rawHops)) {
    throw new Error("TRUSTED_PROXY_HOPS must be an integer between 0 and 10");
  }

  const hops = Number(rawHops);
  if (!Number.isInteger(hops) || hops < 0 || hops > 10) {
    throw new Error("TRUSTED_PROXY_HOPS must be an integer between 0 and 10");
  }

  if (hops === 0) {
    return process.env.NODE_ENV === "development" ? "127.0.0.1" : null;
  }

  const rawForwardedFor = request.headers.get("x-forwarded-for");
  if (rawForwardedFor === null) return null;

  // Do not filter empty elements: doing so would shift the trusted-hop index.
  const chain = rawForwardedFor.split(",").map(value => value.trim());
  if (chain.some(value => value.length === 0) || chain.length < hops) return null;

  const candidate = chain[chain.length - hops];
  return isIP(candidate) ? candidate : null;
}

/**
 * Reject cross-origin mutations. Invalid server configuration is deliberately
 * distinguished from an untrusted/missing Origin header.
 */
export function assertSameOrigin(request: NextRequest): void {
  const expectedValue = process.env.APP_ORIGIN?.trim();
  if (!expectedValue) throw new Error("APP_ORIGIN_MISCONFIGURED");

  let expected: URL;
  try {
    expected = new URL(expectedValue);
  } catch {
    throw new Error("APP_ORIGIN_MISCONFIGURED");
  }
  if (expected.protocol !== "http:" && expected.protocol !== "https:") {
    throw new Error("APP_ORIGIN_MISCONFIGURED");
  }

  const originValue = request.headers.get("origin");
  if (!originValue) throw new Error("ORIGIN_REJECTED");

  let origin: URL;
  try {
    origin = new URL(originValue);
  } catch {
    throw new Error("ORIGIN_REJECTED");
  }
  if ((origin.protocol !== "http:" && origin.protocol !== "https:") || origin.origin !== expected.origin) {
    throw new Error("ORIGIN_REJECTED");
  }
}
