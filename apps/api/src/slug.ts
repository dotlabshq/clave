// Org, birim, iş kolu ve hedef anahtarları için slug.
/**
 * Standart slug (küçük harf, NFD ile aksan atma, ASCII dışı → "-"), önce Türkçe'ye özgü harfler çevrilir:
 * "Işık Yazılım" → "isik-yazilim". @baseworks/core generateSlug noktasız ı'yı siler ("is-k-yaz-l-m";
 * org-service'in slug kuralı). org-service slug'ı `^[a-z0-9-]+$`.
 */
export function slugify(name: string): string {
  const tr: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' }
  const s = name.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (ch) => tr[ch] ?? ch)
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')
  return s.length >= 2 ? s : `org-${s || Math.random().toString(36).slice(2, 6)}`
}
