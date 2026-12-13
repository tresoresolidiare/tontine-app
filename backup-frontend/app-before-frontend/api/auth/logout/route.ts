import { NextRequest, NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/security";
import { revokeCurrentSession } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    await revokeCurrentSession();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Déconnexion impossible" }, { status: 403 });
  }
}
