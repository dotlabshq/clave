// Kişiler formlarının POST'u: `op` API komutunu seçer, sonra Kişiler'e döner (303). Hata mesajı
// API'den (org-service'in kararı, Türkçe) gelir ve sayfada gösterilir.
import type { NextRequest } from "next/server";
import { seeOther } from "@/lib/http";
import { orgApi } from "@/lib/setup";

const enc = encodeURIComponent;

export async function POST(req: NextRequest) {
  const f = await req.formData();
  const v = (k: string) => String(f.get(k) ?? "").trim();
  const op = v("op"), id = enc(v("id"));
  const cmd: Record<string, [string, string, unknown, string]> = {
    invite: ["POST", "/people/invitations", { email: v("email"), role: v("role") }, "invitations"],
    revoke: ["DELETE", `/people/invitations/${id}`, undefined, "invitations"],
    role: ["PATCH", `/people/members/${id}`, { role: v("role") }, "members"],
    remove: ["DELETE", `/people/members/${id}`, undefined, "members"],
  };
  const c = cmd[op];
  if (!c) return seeOther("/app/settings/people");
  const [method, path, body, section] = c;
  const r = await orgApi(method, path, body);
  if (!r) return seeOther("/app");
  if (r.ok) return seeOther(`/app/settings/people?ok=${enc(op)}#${section}`);
  const { message } = (await r.json().catch(() => ({}))) as { message?: string };
  return seeOther(`/app/settings/people?error=${enc(message ?? "Could not save, try again.")}#${section}`);
}
