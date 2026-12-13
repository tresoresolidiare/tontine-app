import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({error:"Session requise"},{status:401});
    const {id} = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({error:"Logo introuvable"},{status:404});
    const result = await query<{mime_type:string;content:Buffer;sha256:string;byte_size:number;file_name:string}>(
      `SELECT mime_type,content,sha256,byte_size,file_name FROM tontine.site_logo_versions WHERE id=$1 LIMIT 1`,[id]);
    if (!result.rowCount) return NextResponse.json({error:"Logo introuvable"},{status:404});
    const logo=result.rows[0];
    const bytes=Buffer.from(logo.content);
    const actual=Buffer.from(createHash("sha256").update(bytes).digest("hex"),"hex");
    const expected=Buffer.from(logo.sha256,"hex");
    if(bytes.length!==logo.byte_size||actual.length!==expected.length||!timingSafeEqual(actual,expected)) {
      return NextResponse.json({error:"Intégrité du logo invalide"},{status:500});
    }
    return new NextResponse(new Uint8Array(bytes),{headers:{
      "Content-Type":logo.mime_type,
      "Content-Disposition":"inline; filename=site-logo-version",
      "Content-Length":String(bytes.length),
      "Cache-Control":"private, no-store, max-age=0",
      "X-Content-Type-Options":"nosniff",
      "Content-Security-Policy":"default-src 'none'; sandbox"
    }});
  } catch(error) {
    console.error("[site/logo-version]",error);
    return NextResponse.json({error:"Lecture de la version du logo impossible"},{status:500});
  }
}
