// Haritanın iş formu (L3) buraya JSON gönderir: id yoksa yeni iş (POST /items), varsa düzenleme
// (PUT /items/:id). Oturum token'ı ve aktif org sunucu tarafında eklenir; tarayıcı API'yi görmez.
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { orgApi } from "@/lib/setup";

export async function POST(req: NextRequest) {
  const { id, ...item } = (await req.json().catch(() => ({}))) as { id?: unknown } & Record<string, unknown>;
  const r = typeof id === "string" && id
    ? await orgApi("PUT", `/items/${encodeURIComponent(id)}`, item)
    : await orgApi("POST", "/items", item);
  if (!r) return NextResponse.json({ error: "unauthenticated", message: "Your session expired, sign in again" }, { status: 401 });
  const out = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(r.ok ? out : { error: out.error ?? "failed", message: out.message ?? "Could not save, try again" }, { status: r.status });
}
