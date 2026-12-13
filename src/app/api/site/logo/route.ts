import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({error:"Session requise"},{status:401});
    const result = await query<{mime_type:string;content:Buffer;sha256:string;byte_size:number}>(
      `SELECT mime_type,content,sha256,byte_size FROM tontine.site_logo_versions
       ORDER BY created_at DESC,id DESC LIMIT 1`);
    const logo = result.rows[0];
    if (!logo) return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
    const bytes = Buffer.isBuffer(logo.content) ? logo.content : Buffer.from(logo.content as unknown as Uint8Array);
    if (bytes.length !== logo.byte_size) return NextResponse.json({error:"Logo invalide"},{status:500});
    const actualHash = createHash("sha256").update(bytes).digest("hex");
    const expectedHash = Buffer.from(logo.sha256, "hex");
    const actualHashBytes = Buffer.from(actualHash, "hex");
    if (expectedHash.length !== actualHashBytes.length || !timingSafeEqual(expectedHash, actualHashBytes)) {
      return NextResponse.json({error:"Intégrité du logo invalide"},{status:500});
    }
    return new NextResponse(new Uint8Array(bytes),{status:200,headers:{
      "Content-Type":logo.mime_type,
      "Content-Disposition":"inline; filename=site-logo",
      "Content-Length":String(bytes.length),
      "Cache-Control":"private, no-store, max-age=0",
      "X-Content-Type-Options":"nosniff",
      "Content-Security-Policy":"default-src 'none'; sandbox"
    }});
  } catch (error) {
    console.error("[site/logo]",error);
    return NextResponse.json({error:"Lecture du logo impossible"},{status:500});
  }
}
