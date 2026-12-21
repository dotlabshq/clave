// Project settings formlarının POST'u (ADR-0013): `op` hangi bölüm; yalnız o bölümün alanları gider, gerisi API'de kalır.
// Boş alan null olur: sub-project'te parent'ın değeri, top-level'da varsayılan.
import type { NextRequest } from "next/server";
import { seeOther } from "@/lib/http";
import { orgApi } from "@/lib/setup";

const enc = encodeURIComponent;

export async function POST(req: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  const f = await req.formData();
  const v = (k: string) => String(f.get(k) ?? "").trim();
  const one = (k: string) => v(k) || null;
  const list = (k: string) => (v(k) ? v(k).split(",").map((x) => x.trim()).filter(Boolean) : null);
  const op = v("op");
  const body: Record<string, Record<string, unknown>> = {
    people: { ...(f.has("lead") ? { lead: one("lead") } : {}), reviewer: one("reviewer"), approvers: { classA: list("classA"), classB: list("classB") } },
    targets: { askTargets: list("askTargets"), handoffTargets: list("handoffTargets") },
    freeze: {
      freeze: f.has("inherit") ? null
        : { on: f.has("on"), reason: v("reason"), until: f.has("on") && v("until") ? Date.parse(`${v("until")}Z`) : null },
    },
    memory: { memory: v("write") ? { write: v("write"), rulesNeedApproval: true } : null },
    capacity: { capacity: v("capacity") === "" ? null : Number(v("capacity")) },
  };
  const back = `/app/settings/projects/${enc(key)}`;
  // Brief ve memory (ADR-0013 faz 3): kendi uçları; memory eylemleri id ile.
  const extra: Record<string, [string, string, unknown]> = {
    brief: ["PUT", `/projects/${enc(key)}/brief`, { text: v("text") }],
    "mem-add": ["POST", `/projects/${enc(key)}/memory`, { kind: v("kind"), text: v("text"), refs: list("refs") ?? [] }],
    "mem-verify": ["POST", `/memory/${enc(v("id"))}/verify`, {}],
    "mem-forget": ["POST", `/memory/${enc(v("id"))}/forget`, { reason: v("reason") }],
    "mem-accept": ["POST", `/memory/${enc(v("id"))}/accept`, {}],
  };
  const section = op.startsWith("mem-") ? "memory-entries" : op;
  if (!body[op] && !extra[op]) return seeOther(back);
  const [method, path, payload] = extra[op] ?? ["PUT", `/projects/${enc(key)}/settings`, body[op]];
  const r = await orgApi(method, path, payload);
  if (!r) return seeOther("/app");
  if (r.ok) return seeOther(`${back}?ok=${enc(op)}#${section}`);
  const { message } = (await r.json().catch(() => ({}))) as { message?: string };
  return seeOther(`${back}?error=${enc(message ?? "Could not save, try again.")}#${section}`);
}
