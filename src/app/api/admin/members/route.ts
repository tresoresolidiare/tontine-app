import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const runtime = "nodejs";

export async function GET() {
  try {
    await requireAdmin();
    const result = await query<{
      id: string;
      phone: string;
      whatsapp_name: string;
      status: string;
      created_at: Date;
    }>(
      `SELECT u.id, u.phone, u.whatsapp_name, u.status, u.created_at
         FROM tontine.users u
        WHERE u.role = 'MEMBER'
        ORDER BY u.created_at DESC, u.id DESC
        LIMIT 500`
    );
    return NextResponse.json({ members: result.rows.map(row => ({
      id: row.id,
      phone: row.phone,
      whatsappName: row.whatsapp_name,
      status: row.status,
      createdAt: row.created_at
    })) });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") {
      return NextResponse.json({ error: "Accès administrateur requis" }, { status: 403 });
    }
    return NextResponse.json({ error: "Liste des membres indisponible" }, { status: 503 });
  }
}
