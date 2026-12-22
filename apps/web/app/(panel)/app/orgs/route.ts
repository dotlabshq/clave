// Yeni org (form POST'u): API POST /orgs, yeni org tercih edilir, panele dönülür. Hata formla (/start) geri döner.
// Barındırılan sürümün limiti (402 limit_reached) mesajıyla forma döner. Plan seçimi yok (#285).
// Yedek dosyası varsa (ADR-0009): önce dosya okunur, org `empty: true` ile açılır, sonra POST /restore.
// Kişinin ilk org'u açılınca dönüş adresine kayıt işareti eklenir (lib/signup): panel sayaca bir `signup` olayı gönderir.
// Başka siteden gelen POST'ta oturum cookie'si (SameSite=Lax) gitmez, token alınamaz, istek düşer.
import type { NextRequest } from "next/server";
import { getAccessToken } from "@/lib/session";
import { seeOther, setFlash, setOrgCookie } from "@/lib/http";
import { listOrgs } from "@/lib/orgs";
import { withSignupFlag } from "@/lib/signup";

export async function POST(req: NextRequest) {
  const token = await getAccessToken();
  if (!token) return seeOther("/app");
  const form = await req.formData();
  const name = String(form.get("name") ?? "").trim();
  // Limit mesajı adreste değil, tek seferlik cookie'de (lib/http setFlash): adresteki metni herkes yazabilir.
  const back = (error: string, message?: string) =>
    message ? setFlash(seeOther(`/start?new=1&error=${error}`), message, "/start") : seeOther(`/start?new=1&error=${error}`);
  const file = form.get("backup");
  let backup: unknown = null;
  if (file instanceof File && file.size > 0) {
    try { backup = JSON.parse(await file.text()); } catch { return back("invalid_backup"); }
  }
  const sample = !backup && form.get("sample") === "on";
  // Boş açılan org kurulum sihirbazına gider; örnek planlı ya da yedekten açılan doğrudan haritaya.
  const firstStop = backup || sample ? "/app" : "/app/welcome";
  // Kişinin ilk org'u kaydın bittiği an (sayaçta `signup`); ikinci org kayıt sayılmaz.
  const first = (await listOrgs().catch(() => [null])).length === 0;
  const api = (process.env.API_SERVICE_URL ?? process.env.API_URL ?? "").replace(/\/+$/, "");
  const r = await fetch(`${api}/orgs`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ name, sample, ...(backup ? { empty: true } : {}) }),
  });
  if (!r.ok) {
    const { error, message } = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
    if (error === "limit_reached") return back("limit_reached", message);
    return back(error === "invalid_name" ? "invalid_name" : "failed");
  }
  const { org } = (await r.json()) as { org: { slug: string } };
  if (backup) {
    const rr = await fetch(`${api}/restore`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "x-org-id": org.slug, "content-type": "application/json" },
      body: JSON.stringify(backup),
    });
    // Org bu noktada açık ve boş (ya da yarım); clave org silmez, kullanıcıya söylenir.
    if (!rr.ok) return back("restore_failed");
  }
  return setOrgCookie(seeOther(first ? withSignupFlag(firstStop) : firstStop), org.slug);
}
