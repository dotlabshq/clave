// Motor bir eylemden ve her canlı bildirimden sonra planı buradan tazeler (`globalThis.claveReload`): aynı plan.json,
// oturumun token'ıyla. Gövde ayrıştırılmadan aktarılır. Next route handler yanıtlarını sıkıştırmaz; plan dotlabs'ta
// ~1,9 MB, bu yüzden tarayıcı kabul ediyorsa burada gzip'lenir (#332: ~450 KB, yavaş bağlantıda saniyeler kazanır).
import { gzipSync } from "node:zlib";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { orgApi } from "@/lib/setup";

export const dynamic = "force-dynamic";

const MIN_GZIP = 1024;

export async function GET(req: NextRequest) {
  const r = await orgApi("GET", "/plan.json");
  if (!r) return NextResponse.json({ error: "unauthenticated", message: "Your session expired, sign in again" }, { status: 401 });
  const body = await r.text().catch(() => "");
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    vary: "accept-encoding",
  };
  if (!body) return new Response("{}", { status: r.status, headers });
  const gzip = /\bgzip\b/i.test(req.headers.get("accept-encoding") ?? "") && body.length >= MIN_GZIP;
  if (!gzip) return new Response(body, { status: r.status, headers });
  return new Response(gzipSync(body), { status: r.status, headers: { ...headers, "content-encoding": "gzip" } });
}
