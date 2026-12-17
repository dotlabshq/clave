// Org takvimi — ADR-0005. Saf fonksiyonlar (foldbase'e bağımlı değil): API yazarken dönemi
// doğrular, "bugünün dönemi"ni ve L0 sütunlarını buradan hesaplar.
//
// Tarihler ISO `YYYY-MM-DD`, `end` dahil değil; karşılaştırma sözlük sırasıyla yapılır.
// Zaman dilimi şimdilik UTC tarih (org saat dilimi gelince `dateOf` ona göre hesaplanır).

export type Period = { key: string; label: string; start: string; end: string }
/** Tanımlı mali yıllar: fy → sıralı dönemler. Tanımsız yıl varsayılandır. */
export type Calendars = Record<string, Period[]>

/** Varsayılan: takvim yılı, Q1–Q4. */
export function defaultPeriods(fy: string): Period[] {
  const y = Number(fy)
  const d = (yy: number, m: number) => `${yy}-${String(m).padStart(2, '0')}-01`
  return [
    { key: 'Q1', label: 'Q1', start: d(y, 1), end: d(y, 4) },
    { key: 'Q2', label: 'Q2', start: d(y, 4), end: d(y, 7) },
    { key: 'Q3', label: 'Q3', start: d(y, 7), end: d(y, 10) },
    { key: 'Q4', label: 'Q4', start: d(y, 10), end: d(y + 1, 1) },
  ]
}

export function periodsFor(fy: string, calendars: Calendars): Period[] {
  return calendars[fy] ?? defaultPeriods(fy)
}

/** Bir mali yılın dönem listesindeki hatalar; boşsa geçerli. Boşluk serbest, çakışma değil. */
export function validatePeriods(periods: Period[]): string[] {
  const errors: string[] = []
  if (periods.length === 0) errors.push('at least one period is required')
  const keys = new Set<string>()
  periods.forEach((p, i) => {
    if (keys.has(p.key)) errors.push(`key '${p.key}' is repeated`)
    keys.add(p.key)
    if (!(p.start < p.end)) errors.push(`'${p.key}': start must be before end`)
    const prev = periods[i - 1]
    if (prev && p.start < prev.end) errors.push(`'${p.key}' overlaps '${prev.key}' or is out of order`)
  })
  return errors
}

export const periodRef = (fy: string, key: string) => `${fy}/${key}`

export function parsePeriodRef(ref: string): { fy: string; key: string } | null {
  const m = /^([0-9]{4})\/(.+)$/.exec(ref)
  return m ? { fy: m[1]!, key: m[2]! } : null
}

/** Dönem referansı takvimde var mı (yazarken API doğrulaması). */
export function periodExists(ref: string, calendars: Calendars): boolean {
  const p = parsePeriodRef(ref)
  return !!p && periodsFor(p.fy, calendars).some((x) => x.key === p.key)
}

export const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * Tarihin düştüğü dönem. Önce tanımlı yıllara bakılır (mali yıl takvim yılından kayabilir),
 * yoksa varsayılan takvim. Tanımlı bir yılın boşluğuna düşen tarih için null.
 */
export function periodAt(date: string, calendars: Calendars): { fy: string; period: Period } | null {
  for (const [fy, periods] of Object.entries(calendars)) {
    const first = periods[0], last = periods[periods.length - 1]
    if (!first || !last || date < first.start || date >= last.end) continue
    const period = periods.find((p) => p.start <= date && date < p.end)
    return period ? { fy, period } : null
  }
  const fy = date.slice(0, 4)
  // Varsayılan yıl, tanımlı bir yılın kapsadığı aralıktaysa yukarıda bulunurdu.
  const period = defaultPeriods(fy).find((p) => p.start <= date && date < p.end)
  return period ? { fy, period } : null
}
