import { createHmac, createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { NextRequest } from "next/server";

/**
 * Read and validate a cryptographic secret once at server startup.
 * Buffer.byteLength checks UTF-8 bytes (not JavaScript character count).
 * Returning `string` after the guard also keeps strict TypeScript typing sound.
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
 * Trust X-Forwarded-For only when the hosting proxy is explicitly configured.
 * TRUSTED_PROXY_HOPS must equal the number of trusted proxies that append to XFF.
 */
export function getClientIp(request: NextRequest): string | null {
  const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? "0");
  if (!Number.isInteger(hops) || hops < 0 || hops > 10) {
    throw new Error("TRUSTED_PROXY_HOPS must be an integer between 0 and 10");
  }

  if (hops === 0) {
    return process.env.NODE_ENV === "development" ? "127.0.0.1" : null;
  }

  const chain = request.headers.get("x-forwarded-for")
    ?.split(",").map(value => value.trim()).filter(Boolean);

  if (!chain || chain.length <= hops) return null;
  const candidate = chain[chain.length - 1 - hops];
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
