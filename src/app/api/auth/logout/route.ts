import { NextRequest, NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/security";
import { revokeCurrentSession } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    await revokeCurrentSession();
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "ORIGIN_REJECTED") {
      return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
    }
    if (message === "APP_ORIGIN_MISCONFIGURED") {
      console.error("[auth/logout] APP_ORIGIN invalide dans la configuration serveur");
      return NextResponse.json({ error: "Configuration serveur invalide." }, { status: 500 });
    }
    console.error("[auth/logout] Échec de révocation de session", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      message
    });
    return NextResponse.json({ error: "Déconnexion impossible." }, { status: 500 });
  }
}
