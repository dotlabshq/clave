"use client";

// Ayarlar bölüm listesi; aktif bölüm adresten. Gruplu (#173): clave'in bölümleri ve realm'in sayfaları (↗, yeni
// sekme değil: realm sayfası "Back to clave" ile Ayarlar'a döner).
import { usePathname } from "next/navigation";

export type Section = { href?: string; label: string; soon?: boolean; external?: boolean };
export type Group = { heading?: string; items: Section[] };

export function SettingsNav({ groups }: { groups: Group[] }) {
  const path = usePathname();
  return (
    <nav className="settings-nav" aria-label="Settings">
      {groups.map((g, i) => (
        <div key={g.heading ?? i} className="settings-group">
          {g.heading && <div className="settings-group-head">{g.heading}</div>}
          {g.items.map((s) =>
            s.href ? (
              <a key={s.label} href={s.href} aria-current={!s.external && path.startsWith(s.href) ? "page" : undefined}>
                {s.label}{s.external && <span className="settings-out" aria-label="opens the realm page">↗</span>}
              </a>
            ) : (
              <span key={s.label} aria-disabled="true">{s.label}{s.soon && <em>soon</em>}</span>
            ),
          )}
        </div>
      ))}
    </nav>
  );
}
