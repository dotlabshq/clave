// Canlı akış: API'nin `GET /events` SSE'sini oturumun token'ıyla tarayıcıya aktarır (token tarayıcıya gitmez).
// PlanMap bir EventSource açar; bildirim gelince planı /app/plan.json'dan tazeler. Tarayıcı kapanınca
// (req.signal) API'ye giden bağlantı da kapanır; API 25 sn'de bir `: ping` yazar (Traefik zaman aşımı).
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { orgApi } from "@/lib/setup";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const r = await orgApi("GET", "/events", undefined, { signal: req.signal });
  if (!r) return NextResponse.json({ error: "unauthenticated", message: "Your session expired, sign in again" }, { status: 401 });
  if (!r.ok || !r.body) {
    const out = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json({ error: out.error ?? "failed", message: out.message ?? "Could not open the live stream" }, { status: r.status });
  }
  return new Response(r.body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
