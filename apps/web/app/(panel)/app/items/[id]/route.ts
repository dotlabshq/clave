// Tek iş, tam günlüğüyle (ADR-0017): motor ayrıntıyı açınca ve canlı akışta değişen işi buradan çeker (`globalThis.claveItem`).
// API plan.json ile aynı süzgeçleri uygular; 404 = iş görünmüyor (dönem dışı, viewer).
import { NextResponse } from "next/server";
import { orgApi } from "@/lib/setup";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await orgApi("GET", `/items/${encodeURIComponent(id)}`);
  if (!r) return NextResponse.json({ error: "unauthenticated", message: "Your session expired, sign in again" }, { status: 401 });
  return NextResponse.json(await r.json().catch(() => ({})), { status: r.status, headers: { "cache-control": "no-store" } });
}
