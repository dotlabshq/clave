// Ayarlar › Org'daki "Yedeği indir": API GET /backup (ADR-0009), aktif org adına; dosya olarak döner.
// Yalnız sahip/yönetici; API rolü PDP'den sorar, başkasına 403.
import { NextResponse } from "next/server";
import { orgApi } from "@/lib/setup";

export async function GET() {
  const r = await orgApi("GET", "/backup");
  if (!r) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!r.ok) return NextResponse.json(await r.json().catch(() => ({ error: "failed" })), { status: r.status });
  return new NextResponse(r.body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": r.headers.get("content-disposition") ?? 'attachment; filename="clave-yedek.json"',
      "cache-control": "no-store",
    },
  });
}
