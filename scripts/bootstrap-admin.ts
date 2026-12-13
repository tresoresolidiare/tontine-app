import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { pool } from "../src/lib/db";
import { hashPassword } from "../src/lib/password";
import { keyedHash } from "../src/lib/security";

async function main() {
  const rl = createInterface({ input, output });
  try {
    const expectedSecret = process.env.BOOTSTRAP_ADMIN_SECRET;
    if (!expectedSecret || expectedSecret.length < 32) {
      throw new Error("Set a temporary BOOTSTRAP_ADMIN_SECRET of at least 32 characters.");
    }

    const suppliedSecret = await rl.question("Bootstrap secret: ");
    if (suppliedSecret !== expectedSecret) throw new Error("Invalid bootstrap secret.");

    const phone = (await rl.question("Admin phone in E.164 format (+229...): ")).trim();
    const whatsappName = (await rl.question("Admin display name: ")).trim();
    const password = await rl.question("Initial password (12+ characters): ");

    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error("Invalid phone format.");
    if (whatsappName.length < 2 || whatsappName.length > 80) throw new Error("Invalid display name.");
    if (password.length < 12 || password.length > 128) throw new Error("Password must contain 12 to 128 characters.");

    const passwordHash = await hashPassword(password);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL search_path = tontine, public");
      await client.query("LOCK TABLE tontine.users IN EXCLUSIVE MODE");
      const admins = await client.query("SELECT count(*)::int AS count FROM tontine.users WHERE role='ADMIN'");
      if (admins.rows[0].count !== 0) throw new Error("An administrator already exists. Bootstrap is one-time only.");

      const inserted = await client.query(
        `INSERT INTO tontine.users(phone, whatsapp_name, password_hash, role, status)
         VALUES ($1, $2, $3, 'ADMIN', 'ACTIVE') RETURNING id`,
        [phone, whatsappName, passwordHash]
      );
      await client.query(
        `INSERT INTO tontine.audit_logs(actor_id, action, entity_type, entity_id, details)
         VALUES ($1, 'INITIAL_ADMIN_CREATED', 'USER', $1,
                 jsonb_build_object('phoneHash', $2::text))`,
        [inserted.rows[0].id, keyedHash(phone, "audit-phone")]
      );
      await client.query("COMMIT");
      output.write(`Initial administrator created: ${inserted.rows[0].id}\n`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } finally {
    rl.close();
    await pool.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Bootstrap failed");
  process.exitCode = 1;
});
