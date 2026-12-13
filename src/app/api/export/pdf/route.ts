import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { query } from "@/lib/db";
import { assertSameOrigin } from "@/lib/security";

export const runtime = "nodejs";

type BrandingRow = { site_name: string; admin_display_name: string; logo_url: string | null; group_name: string };

const CP1252: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87,
  "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e,
  "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96,
  "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c,
  "ž": 0x9e, "Ÿ": 0x9f
};

function winAnsi(value: string): string {
  const normalized = value.normalize("NFC");
  let output = "";
  for (const char of normalized) {
    const point = char.codePointAt(0) ?? 32;
    if (point >= 32 && point <= 126 || point >= 160 && point <= 255) output += char;
    else if (CP1252[char] !== undefined) output += String.fromCharCode(CP1252[char]);
    else if (char === "\t") output += "    ";
    else if (char === "\n" || char === "\r") output += char;
    else if (char === "·" || char === "•") output += "-";
    else if (char === "×") output += "x";
    else if (char === "₣" || char === "₦") output += "XOF";
    else {
      const fallback = char.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
      output += /^[\x20-\x7e]+$/.test(fallback) ? fallback : " ";
    }
  }
  return output;
}

function pdfLiteral(value: string): string {
  return winAnsi(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapLine(value: string, max: number): string[] {
  const words = value.normalize("NFC").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (word.length > max) {
      if (line) { lines.push(line); line = ""; }
      for (let i = 0; i < word.length; i += max) lines.push(word.slice(i, i + max));
      continue;
    }
    if (!line) line = word;
    else if ((line + " " + word).length <= max) line += " " + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

function buildPdf(title: string, branding: BrandingRow, issuedAt: string, text: string): Buffer {
  const rawLines = text.replace(/\r/g, "").split("\n");
  const prepared: Array<{ text: string; kind: "heading" | "body" | "blank" }> = [];
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) { prepared.push({ text: "", kind: "blank" }); continue; }
    const isHeading = /^(COTISATIONS|RAMASSAGES|REGISTRE|RÉCAPITULATIF|REÇU|INFORMATIONS|DÉTAILS|HISTORIQUE|PREUVES?)(\s|$)/i.test(trimmed) || /^[-=]{3,}$/.test(trimmed);
    for (const line of wrapLine(trimmed, 86)) prepared.push({ text: line, kind: isHeading ? "heading" : "body" });
  }

  const pages: string[][] = [];
  let current: string[] = [];
  let y = 0;
  const startPage = () => {
    current = [];
    pages.push(current);
    current.push("q 0.055 0.105 0.18 rg 0 770 595 72 re f Q");
    current.push(`BT /F2 17 Tf 1 1 1 rg 42 813 Td (${pdfLiteral(branding.site_name || "Registre de tontine")}) Tj ET`);
    current.push(`BT /F1 9 Tf 0.86 0.91 0.97 rg 42 795 Td (${pdfLiteral(`Groupe : ${branding.group_name || "—"}`)}) Tj ET`);
    current.push(`BT /F1 9 Tf 0.86 0.91 0.97 rg 42 781 Td (${pdfLiteral(`Administrateur / agent : ${branding.admin_display_name || "—"}`)}) Tj ET`);
    current.push("q 0.08 0.48 0.42 rg 42 744 511 2 re f Q");
    current.push(`BT /F2 15 Tf 0.08 0.13 0.21 rg 42 718 Td (${pdfLiteral(title)}) Tj ET`);
    current.push(`BT /F1 8 Tf 0.32 0.38 0.45 rg 42 701 Td (${pdfLiteral(`Document : ${title}    Édité le : ${issuedAt}`)}) Tj ET`);
    current.push("q 0.88 0.91 0.94 RG 42 688 m 553 688 l S Q");
    y = 666;
  };
  startPage();
  for (const item of prepared) {
    if (y < 64) startPage();
    if (item.kind === "blank") { y -= 7; continue; }
    if (item.kind === "heading") {
      current.push(`BT /F2 10 Tf 0.08 0.35 0.34 rg 42 ${y} Td (${pdfLiteral(item.text.replace(/^[-=]+$/, "DÉTAILS"))}) Tj ET`);
      y -= 18;
    } else {
      current.push(`BT /F1 9 Tf 0.12 0.17 0.23 rg 48 ${y} Td (${pdfLiteral(item.text)}) Tj ET`);
      y -= 14;
    }
  }
  pages.forEach((commands, index) => {
    commands.push("q 0.82 0.86 0.9 RG 42 42 m 553 42 l S Q");
    commands.push(`BT /F1 8 Tf 0.4 0.45 0.52 rg 500 27 Td (${pdfLiteral(`Page ${index + 1} / ${pages.length}`)}) Tj ET`);
  });

  const objects: Buffer[] = [];
  const add = (value: string) => objects.push(Buffer.from(value, "latin1"));
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageObjectIds: number[] = [];
  pages.forEach((commands, index) => {
    const pageId = 5 + index * 2;
    const contentId = pageId + 1;
    pageObjectIds.push(pageId);
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`);
    const stream = Buffer.from(commands.join("\n"), "latin1");
    objects.push(Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, "latin1"), stream, Buffer.from("\nendstream", "latin1")]));
  });
  objects[1] = Buffer.from(`<< /Type /Pages /Kids [${pageObjectIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`, "latin1");

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  const offsets: number[] = [0];
  let length = chunks[0].length;
  objects.forEach((object, index) => {
    offsets.push(length);
    const head = Buffer.from(`${index + 1} 0 obj\n`, "latin1");
    const tail = Buffer.from("\nendobj\n", "latin1");
    chunks.push(head, object, tail);
    length += head.length + object.length + tail.length;
  });
  const xrefOffset = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  chunks.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(chunks);
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Session requise" }, { status: 401 });
    const body = await request.json() as { title?: unknown; documentType?: unknown; text?: unknown; fileName?: unknown };
    if (typeof body.text !== "string" || body.text.trim().length < 1 || body.text.length > 12000) {
      return NextResponse.json({ error: "Contenu PDF invalide" }, { status: 400 });
    }
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 100) : "Document tontine";
    const documentType = typeof body.documentType === "string" ? body.documentType.trim().slice(0, 100) : title;
    const [brandingResult, timeResult] = await Promise.all([
      query<BrandingRow>(`SELECT s.site_name,s.admin_display_name,s.logo_url,g.name AS group_name
        FROM tontine.site_settings s CROSS JOIN LATERAL (SELECT name FROM tontine.groups ORDER BY created_at LIMIT 1) g
        WHERE s.id=1 LIMIT 1`),
      query<{ issued_at: string }>("SELECT to_char(clock_timestamp() AT TIME ZONE 'Africa/Porto-Novo','DD/MM/YYYY HH24:MI:SS') AS issued_at")
    ]);
    const branding = brandingResult.rows[0] ?? { site_name: "Tontine", admin_display_name: "—", logo_url: null, group_name: "—" };
    const issuedAt = timeResult.rows[0]?.issued_at ?? new Date().toLocaleString("fr-FR", { timeZone: "Africa/Porto-Novo" });
    const fullText = `SITE : ${branding.site_name || "Tontine"}\nGROUPE : ${branding.group_name || "—"}\nADMINISTRATEUR / AGENT : ${branding.admin_display_name || "—"}\nTYPE DE DOCUMENT : ${documentType}\nDATE ET HEURE D’ÉDITION : ${issuedAt}\n\n${body.text}`;
    const content = buildPdf(title, branding, issuedAt, fullText);
    const file = typeof body.fileName === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(body.fileName) ? body.fileName : "document-tontine";
    return new NextResponse(new Uint8Array(content), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${file}.pdf"`,
        "Content-Length": String(content.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    console.error("[pdf-export]", error);
    return NextResponse.json({ error: message === "UNAUTHORIZED" ? "Session requise" : "Export PDF impossible" }, { status: message === "UNAUTHORIZED" ? 401 : 500 });
  }
}
