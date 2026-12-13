import { cookies } from "next/headers";
import { query } from "@/lib/db";
import { hashSessionToken, newSessionToken } from "@/lib/security";

const COOKIE = "tontine_session";
const ttlDays = Math.min(30, Math.max(1, Number(process.env.SESSION_TTL_DAYS ?? "7")));

export type AuthUser = {
  id: string;
  phone: string;
  whatsapp_name: string;
  role: "ADMIN" | "MEMBER";
  status: "ACTIVE" | "SUSPENDED" | "ARCHIVED";
};

export async function createSession(userId: string): Promise<void> {
  const token = newSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + ttlDays * 86400_000);

  await query(
    `INSERT INTO tontine.user_sessions(user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, tokenHash, expiresAt]
  );

  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt
  });
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;

  const result = await query<AuthUser>(
    `SELECT u.id, u.phone, u.whatsapp_name, u.role, u.status
       FROM tontine.user_sessions s
       JOIN tontine.users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
      LIMIT 1`,
    [hashSessionToken(token)]
  );

  const user = result.rows[0] ?? null;
  if (!user || user.status !== "ACTIVE") return null;
  return user;
}

export async function requireAdmin(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") throw new Error("UNAUTHORIZED");
  return user;
}

export async function revokeCurrentSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    await query(
      `UPDATE tontine.user_sessions
          SET revoked_at = now(), last_activity_at = now()
        WHERE token_hash = $1 AND revoked_at IS NULL`,
      [hashSessionToken(token)]
    );
  }
  jar.delete(COOKIE);
}
