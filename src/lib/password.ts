import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const SCRYPT_OPTIONS = {
  N: 1 << 15,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024
} as const;

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, KEY_LENGTH, SCRYPT_OPTIONS, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey as Buffer);
    });
  });
}

/** Format: scrypt$v=1$N=32768$r=8$p=1$<salt-base64url>$<key-base64url>. */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== "string" || password.length < 1 || password.length > 1024) {
    throw new Error("Invalid password input");
  }
  const salt = randomBytes(SALT_LENGTH);
  const key = await deriveKey(password, salt);
  return [
    "scrypt", "v=1", `N=${SCRYPT_OPTIONS.N}`, `r=${SCRYPT_OPTIONS.r}`,
    `p=${SCRYPT_OPTIONS.p}`, salt.toString("base64url"), key.toString("base64url")
  ].join("$");
}

export async function verifyPassword(encodedHash: string, password: string): Promise<boolean> {
  if (typeof encodedHash !== "string" || typeof password !== "string" ||
      encodedHash.length > 512 || password.length > 1024) return false;

  const parts = encodedHash.split("$");
  if (parts.length !== 7 || parts[0] !== "scrypt" || parts[1] !== "v=1" ||
      parts[2] !== `N=${SCRYPT_OPTIONS.N}` ||
      parts[3] !== `r=${SCRYPT_OPTIONS.r}` ||
      parts[4] !== `p=${SCRYPT_OPTIONS.p}`) return false;

  try {
    const salt = Buffer.from(parts[5], "base64url");
    const expected = Buffer.from(parts[6], "base64url");
    if (salt.length !== SALT_LENGTH || expected.length !== KEY_LENGTH) return false;
    const actual = await deriveKey(password, salt);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export const hashOtp = hashPassword;
export const verifyOtp = verifyPassword;
