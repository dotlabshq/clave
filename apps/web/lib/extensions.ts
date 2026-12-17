// Eklentiler (@baseworks/extensions, #285): clave-api'nin /whoami'si aktif org için menüyü verir. Panel eklentileri
// tanımaz: "status" öğesi üst çubukta bir rozet, "settings" öğesi Ayarlar'da bir bağlantı olur. Self-host'ta
// eklenti yoksa menü boş ve hiçbiri görünmez. Barındırılan servisin faturalaması bu yoldan gelir.
import { cache } from "react";
import { orgApi } from "@/lib/setup";

export type MenuEntry = { id: string; label: string; href: string; placement: string; order: number; extension: string };
export type Status = { text: string; cta?: string; href?: string };

const PREFIX = "/v1/x/";

/** Eklentinin uç adresi (/v1/x/<ad>/…) → API'deki yolu (/x/<ad>/…). Başka bir adres null: panel yalnız eklenti uçlarını açar. */
export function apiPathOf(href: string): string | null {
  if (!href.startsWith(PREFIX)) return null;
  const rest = href.slice(PREFIX.length);
  return /^[a-z0-9][a-z0-9-]*(\/[A-Za-z0-9._~-]+)*$/.test(rest) ? `/x/${rest}` : null;
}

/** Panelin açılış sayfası: eklentinin ucunu Ayarlar içinde çağırır (app/(panel)/app/settings/x). */
export const panelPathOf = (href: string) => {
  const p = apiPathOf(href);
  return p ? `/app/settings${p}` : null;
};

/** Aktif org'un eklenti menüsü; istek başına bir kez. Ulaşılamazsa boş. */
export const loadMenu = cache(async (): Promise<MenuEntry[]> => {
  const r = await orgApi("GET", "/whoami").catch(() => null);
  if (!r?.ok) return [];
  const { menu } = (await r.json()) as { menu?: MenuEntry[] };
  return (menu ?? []).filter((m) => apiPathOf(m.href)).sort((a, b) => a.order - b.order);
});

/** Üst çubuğun rozetleri: "status" öğelerinin uçlarından { text, cta?, href? }. Cevap vermeyen ya da metinsiz olan görünmez. */
export const loadStatus = cache(async (): Promise<Status[]> => {
  const items = (await loadMenu()).filter((m) => m.placement === "status");
  const out = await Promise.all(items.map(async (m) => {
    const r = await orgApi("GET", apiPathOf(m.href)!).catch(() => null);
    if (!r?.ok) return null;
    const s = (await r.json().catch(() => null)) as Partial<Status> | null;
    if (!s || typeof s.text !== "string" || !s.text) return null;
    const href = typeof s.href === "string" ? panelPathOf(s.href) : null;
    return { text: s.text, ...(typeof s.cta === "string" && href ? { cta: s.cta, href } : {}) };
  }));
  return out.filter((s): s is Status => !!s);
});

/** Ayarlar'daki bağlantılar: "settings" öğeleri (eklenti izni olmayana zaten gelmez). */
export const settingsLinks = async () =>
  (await loadMenu()).filter((m) => m.placement === "settings").map((m) => ({ href: panelPathOf(m.href)!, label: m.label }));
