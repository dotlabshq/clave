// Agent formlarının POST'u (#174): profil (birim, tür, açıklama), oturumu günlükte kapatma, plandan kaldırma; sonra Agent'lar'a döner (303).
import type { NextRequest } from "next/server";
import { seeOther } from "@/lib/http";
import { orgApi } from "@/lib/setup";

const enc = encodeURIComponent;

export async function POST(req: NextRequest) {
  const f = await req.formData();
  const v = (k: string) => String(f.get(k) ?? "").trim();
  const op = v("op");
  const cmd: Record<string, [string, string, unknown]> = {
    profile: ["PATCH", `/agents/${enc(v("agent"))}`, { unit: v("unit"), kind: v("kind"), description: v("description"), capacity: v("capacity") === "" ? null : Number(v("capacity")) }],
    end_session: ["POST", `/agents/sessions/${enc(v("session"))}/end`, {}],
    remove: ["POST", `/agents/${enc(v("agent"))}/remove`, {}],
  };
  const c = cmd[op];
  if (!c) return seeOther("/app/settings/agents");
  const r = await orgApi(...c);
  if (!r) return seeOther("/app");
  if (r.ok) return seeOther(`/app/settings/agents?ok=${enc(op)}`);
  const { message } = (await r.json().catch(() => ({}))) as { message?: string };
  return seeOther(`/app/settings/agents?error=${enc(message ?? "Could not save, try again.")}`);
}
