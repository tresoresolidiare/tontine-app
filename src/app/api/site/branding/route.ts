import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    const [settings, logo] = await Promise.all([
      query<{site_name:string;admin_display_name:string;logo_url:string|null;group_name:string}>(
        `SELECT s.site_name,s.admin_display_name,s.logo_url,
          (SELECT name FROM tontine.groups ORDER BY created_at LIMIT 1) AS group_name
         FROM tontine.site_settings s WHERE s.id=1`),
      query<{id:string}>(`SELECT id FROM tontine.site_logo_versions ORDER BY created_at DESC,id DESC LIMIT 1`)
    ]);
    const row = settings.rows[0];
    return NextResponse.json(row ? {...row,logo_url:logo.rowCount?(user?"/api/site/logo":null):row.logo_url} :
      {site_name:"Tontine",admin_display_name:"",logo_url:logo.rowCount?(user?"/api/site/logo":null):null,group_name:""}, {
      headers:{"Cache-Control":"no-store"}
    });
  } catch (error) {
    console.error("[site/branding]",error);
    return NextResponse.json({site_name:"Tontine",admin_display_name:"",logo_url:null,group_name:""},{status:200});
  }
}
