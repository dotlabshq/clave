// Haritanın karar düğmeleri (ADR-0010): review, onay kararı, soru cevabı, serbest bırakma (#273); işin label'ları (ADR-0012). Motor `globalThis.claveAct` ile buraya
// gönderir; oturum token'ı ve aktif org sunucu tarafında eklenir. Hangi düğmenin görüneceğini plan.json `allowed` söyler.
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { orgApi } from "@/lib/setup";

const PATHS: Record<string, (id: string) => string> = {
  review: (id) => `/items/${encodeURIComponent(id)}/review`,
  decide: (id) => `/approvals/${encodeURIComponent(id)}/decide`,
  answer: (id) => `/approvals/${encodeURIComponent(id)}/answer`,
  release: (id) => `/items/${encodeURIComponent(id)}/release`, // #273: bekleyen işi agent'tan al
  label: (id) => `/items/${encodeURIComponent(id)}/labels`,   // ADR-0012: {add, remove}
};
const METHOD: Record<string, "POST" | "PUT"> = { label: "PUT" };

export async function POST(req: NextRequest) {
  const { kind, id, ...body } = (await req.json().catch(() => ({}))) as { kind?: unknown; id?: unknown } & Record<string, unknown>;
  const path = typeof kind === "string" && typeof id === "string" && id ? PATHS[kind]?.(id) : undefined;
  if (!path) return NextResponse.json({ error: "invalid_action", message: "Unknown action" }, { status: 400 });
  const r = await orgApi(METHOD[kind as string] ?? "POST", path, body);
  if (!r) return NextResponse.json({ error: "unauthenticated", message: "Your session expired, sign in again" }, { status: 401 });
  const out = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(r.ok ? out : { error: out.error ?? "failed", message: out.message ?? "That didn't work, try again" }, { status: r.status });
}
