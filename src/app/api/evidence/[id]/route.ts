import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{id:string}> }) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({error:"Session requise"},{status:401});
    const {id} = await context.params;
    const result = await query<{file_name:string;mime_type:string;content:Buffer;sha256:string;member_id:string}>(
      `SELECT p.file_name,p.mime_type,p.content,p.sha256,p.member_id
         FROM tontine.proof_attachments p
         JOIN tontine.memberships m ON m.id=p.member_id
        WHERE p.id=$1 AND ($2='ADMIN' OR (m.user_id=$3 AND m.archived_at IS NULL)) LIMIT 1`,[id,user.role,user.id]);
    if (!result.rowCount) return NextResponse.json({error:"Pièce introuvable ou accès refusé"},{status:404});
    const row=result.rows[0];
    const bytes=Buffer.from(row.content);
    const {createHash}=await import("node:crypto");
    if(createHash("sha256").update(bytes).digest("hex")!==row.sha256) return NextResponse.json({error:"Intégrité de la pièce invalide"},{status:500});
    return new NextResponse(new Uint8Array(bytes),{headers:{"Content-Type":row.mime_type,"Content-Length":String(bytes.length),"Content-Disposition":`inline; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"}});
  } catch(error) {
    console.error("[evidence/read]",error);
    return NextResponse.json({error:"Lecture de la pièce impossible"},{status:500});
  }
}
