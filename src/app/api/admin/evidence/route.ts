import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { inTransaction } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { assertSameOrigin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BYTES = 5 * 1024 * 1024;

function detectMime(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const admin = await requireAdmin();
    const form = await request.formData();
    const sourceType = String(form.get("sourceType") ?? "");
    const sourceId = String(form.get("sourceId") ?? "");
    const file = form.get("file");
    if (!["CONTRIBUTION", "COLLECTION", "MANUAL_COLLECTION"].includes(sourceType) || !/^[0-9a-f-]{36}$/i.test(sourceId) || !(file instanceof File)) {
      return NextResponse.json({ error: "Pièce ou opération invalide" }, { status: 400 });
    }
    if (file.size < 1 || file.size > MAX_BYTES) return NextResponse.json({ error: "Image limitée à 5 Mo" }, { status: 413 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const mime = detectMime(bytes);
    if (!mime) return NextResponse.json({ error: "Format refusé : JPEG, PNG ou WebP uniquement" }, { status: 415 });
    const name = file.name.replace(/[^\p{L}\p{N}._-]/gu, "_").slice(0, 180) || "preuve-image";
    const sha = createHash("sha256").update(bytes).digest("hex");
    const inserted = await inTransaction(async client => {
      let scope;
      if (sourceType === "CONTRIBUTION") {
        scope = await client.query<{member_id:string;group_id:string}>("SELECT member_id,group_id FROM tontine.contributions WHERE id=$1", [sourceId]);
      } else if (sourceType === "MANUAL_COLLECTION") {
        scope = await client.query<{member_id:string;group_id:string}>("SELECT member_id,group_id FROM tontine.manual_collections WHERE id=$1", [sourceId]);
      } else {
        scope = await client.query<{member_id:string;group_id:string}>(`SELECT d.member_id,cy.group_id FROM tontine.collections c JOIN tontine.draws d ON d.id=c.draw_id JOIN tontine.cycles cy ON cy.id=d.cycle_id WHERE c.id=$1`, [sourceId]);
      }
      if (!scope.rowCount) throw new Error("SOURCE_NOT_FOUND");
      const row = scope.rows[0];
      const result = await client.query<{id:string;created_at:string}>(`INSERT INTO tontine.proof_attachments
        (group_id,member_id,source_type,source_id,file_name,mime_type,byte_size,sha256,content,uploaded_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,created_at`,
        [row.group_id,row.member_id,sourceType,sourceId,name,mime,bytes.length,sha,bytes,admin.id]);
      await client.query(`INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details)
        VALUES($1,'PROOF_ATTACHMENT_ADDED','PROOF_ATTACHMENT',$2,$3::jsonb)`,
        [admin.id,result.rows[0].id,JSON.stringify({sourceType,sourceId,memberId:row.member_id,fileName:name,mimeType:mime,byteSize:bytes.length,sha256:sha})]);
      return result.rows[0];
    });
    return NextResponse.json({ ok:true, evidence:inserted }, { status:201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "UNAUTHORIZED") return NextResponse.json({error:"Accès administrateur requis"},{status:403});
    if (message === "SOURCE_NOT_FOUND") return NextResponse.json({error:"Opération financière introuvable"},{status:404});
    if (message === "PROOF_SOURCE_SCOPE_MISMATCH") return NextResponse.json({error:"La preuve ne correspond pas à cette opération"},{status:409});
    console.error("[admin/evidence]",error);
    return NextResponse.json({error:"Enregistrement de la preuve impossible"},{status:500});
  }
}
