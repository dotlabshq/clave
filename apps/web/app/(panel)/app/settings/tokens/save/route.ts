// Kişisel token iptali; sonra Erişim token'ları'na döner (303).
import type { NextRequest } from "next/server";
import { seeOther } from "@/lib/http";
import { orgApi } from "@/lib/setup";

const enc = encodeURIComponent;

export async function POST(req: NextRequest) {
  const id = String((await req.formData()).get("id") ?? "").trim();
  if (!id) return seeOther("/app/settings/tokens");
  const r = await orgApi("DELETE", `/me/tokens/${enc(id)}`);
  if (!r) return seeOther("/app");
  if (r.ok) return seeOther("/app/settings/tokens?ok=revoke");
  const { message } = (await r.json().catch(() => ({}))) as { message?: string };
  return seeOther(`/app/settings/tokens?error=${enc(message ?? "Could not revoke, try again.")}`);
}
