// Aktif org. Token'da org yok (baseworks ADR-042): kullanıcının org'ları API'den (org-service) gelir,
// seçim bir cookie'de durur, API'ye X-Org-Id olarak gider ve orada PDP'den geçer. Cookie yalnız bir
// tercih; yetki değildir, yanlış ya da eski bir değer API'de 403 olur.
import { cache } from "react";
import { cookies } from "next/headers";
import { getAccessToken } from "@/lib/session";

export const ORG_COOKIE = "clave_org";

/** `sample`: org örnek (kurgusal şirket) planla açıldı. */
export type Org = { id: string; slug: string; name: string; role: "owner" | "admin" | "member" | "viewer"; sample?: boolean };

export const ROLE: Record<string, string> = { owner: "owner", admin: "admin", member: "member", viewer: "viewer" };

const apiBase = () => (process.env.API_SERVICE_URL ?? process.env.API_URL ?? "").replace(/\/+$/, "");

/** İstek başına bir kez: layout ve sayfa aynı cevabı paylaşır. */
export const listOrgs = cache(async (): Promise<Org[]> => {
  const token = await getAccessToken();
  if (!token) return [];
  const r = await fetch(`${apiBase()}/orgs`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!r.ok) throw new Error(`orgs: HTTP ${r.status}`);
  return ((await r.json()) as { orgs: Org[] }).orgs;
});

/** Cookie'deki org listede varsa o, yoksa ilki; hiç org yoksa null. */
export const activeOrg = cache(async (): Promise<Org | null> => {
  const orgs = await listOrgs();
  const want = (await cookies()).get(ORG_COOKIE)?.value;
  return orgs.find((o) => o.slug === want || o.id === want) ?? orgs[0] ?? null;
});
