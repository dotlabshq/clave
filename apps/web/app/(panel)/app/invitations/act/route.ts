// Davet kabul / ret. Kabul edilince o org aktif olur ve panele dönülür; hata ya da ret Davetlerin'e.
import type { NextRequest } from "next/server";
import { seeOther, setOrgCookie } from "@/lib/http";
import { userApi } from "@/lib/people";

const enc = encodeURIComponent;

export async function POST(req: NextRequest) {
  const f = await req.formData();
  const v = (k: string) => String(f.get(k) ?? "").trim();
  const op = v("op"), id = v("id"), org = v("org");
  if (!id || (op !== "accept" && op !== "decline")) return seeOther("/app/invitations");
  const r = await userApi("POST", `/invitations/${enc(id)}/${op}`);
  if (!r) return seeOther("/app");
  if (!r.ok) {
    const { message } = (await r.json().catch(() => ({}))) as { message?: string };
    return seeOther(`/app/invitations?error=${enc(message ?? "That didn't work, try again.")}`);
  }
  if (op === "decline") return seeOther("/app/invitations?ok=decline");
  const res = seeOther("/app");
  return org ? setOrgCookie(res, org) : res;
}
