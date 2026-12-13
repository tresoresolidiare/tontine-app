import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { inTransaction } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { assertSameOrigin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_DIMENSION = 2048;
const MAX_PIXELS = 4_194_304;

type ImageInfo = { mime: "image/jpeg" | "image/png" | "image/webp"; width: number; height: number };

function dimensions(bytes: Buffer): ImageInfo | null {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    if (bytes.toString("ascii", 12, 16) !== "IHDR") return null;
    return { mime: "image/png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) { offset++; continue; }
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) break;
      const marker = bytes[offset++];
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
        if (length < 7) return null;
        return { mime: "image/jpeg", height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
      }
      offset += length;
    }
    return null;
  }
  if (bytes.length >= 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    const chunk = bytes.toString("ascii", 12, 16);
    if (chunk === "VP8X") {
      return { mime: "image/webp", width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    }
    if (chunk === "VP8 " && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return { mime: "image/webp", width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
      const b1=bytes[21], b2=bytes[22], b3=bytes[23], b4=bytes[24];
      return { mime: "image/webp", width: 1 + (((b2 & 0x3f) << 8) | b1), height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)) };
    }
  }
  return null;
}

function safeName(name: string): string {
  return name.replace(/[^\p{L}\p{N}._-]/gu, "_").slice(0, 180) || "logo";
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const admin = await requireAdmin();
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_BYTES + 65536) {
      return NextResponse.json({ error: "Requête trop volumineuse" }, { status: 413 });
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Fichier image manquant" }, { status: 400 });
    if (file.size < 1 || file.size > MAX_BYTES) return NextResponse.json({ error: "Le logo doit peser au maximum 2 Mo" }, { status: 413 });
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length !== file.size) return NextResponse.json({ error: "Fichier incomplet" }, { status: 400 });
    const info = dimensions(bytes);
    if (!info) return NextResponse.json({ error: "Format réel invalide : JPEG, PNG ou WebP uniquement" }, { status: 415 });
    if (info.width < 1 || info.height < 1 || info.width > MAX_DIMENSION || info.height > MAX_DIMENSION || info.width * info.height > MAX_PIXELS) {
      return NextResponse.json({ error: "Dimensions du logo limitées à 2048 × 2048 pixels et 4 mégapixels" }, { status: 413 });
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const result = await inTransaction(async client => {
      const inserted = await client.query<{id:string;created_at:string}>(`
        INSERT INTO tontine.site_logo_versions(file_name,mime_type,byte_size,width,height,sha256,content,uploaded_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,created_at`,
        [safeName(file.name),info.mime,bytes.length,info.width,info.height,sha256,bytes,admin.id]);
      await client.query(`INSERT INTO tontine.audit_logs(actor_id,action,entity_type,entity_id,details)
        VALUES($1,'SITE_LOGO_VERSION_ADDED','SITE_LOGO',$2,$3::jsonb)`,
        [admin.id,inserted.rows[0].id,JSON.stringify({fileName:safeName(file.name),mimeType:info.mime,byteSize:bytes.length,width:info.width,height:info.height,sha256})]);
      return inserted.rows[0];
    });
    return NextResponse.json({ok:true,logo:result},{status:201});
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "UNAUTHORIZED") return NextResponse.json({error:"Accès administrateur requis"},{status:403});
    console.error("[admin/site-logo]",error);
    return NextResponse.json({error:"Import du logo impossible"},{status:500});
  }
}
