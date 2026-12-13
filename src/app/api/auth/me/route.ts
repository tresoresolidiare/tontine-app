import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";

export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ authenticated: false }, { status: 200 });
    return NextResponse.json({
      authenticated: true,
      user: {
        id: user.id,
        phone: user.phone,
        whatsappName: user.whatsapp_name,
        role: user.role,
        status: user.status
      }
    });
  } catch {
    return NextResponse.json({ error: "Session indisponible" }, { status: 503 });
  }
}
