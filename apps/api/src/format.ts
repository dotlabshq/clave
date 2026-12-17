// plan.json'daki insan için zaman metinleri ("2 gün önce", "bugün 09:12", "16 Eki 17:00").
// Prototip bunları olduğu gibi gösterir; hesap burada, gösterim saat diliminde.
const TZ = process.env.DISPLAY_TZ ?? 'Europe/Istanbul'

const dayKey = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(ms) // YYYY-MM-DD
const hhmm = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(ms)
const dayMonth = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' }).format(ms)

/** "12 sn önce", "3 dk önce", "2 sa önce", "4 gün önce". */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

/** "bugün 09:12", "dün 15:40", "16 Eki 17:00"; gece yarısı ise saat yazılmaz ("1 Eki"). */
export function when(ms: number, now = Date.now()): string {
  const t = hhmm(ms)
  if (dayKey(ms) === dayKey(now)) return `today ${t}`
  if (dayKey(ms) === dayKey(now - 86_400_000)) return `yesterday ${t}`
  return t === '00:00' ? dayMonth(ms) : `${dayMonth(ms)} ${t}`
}

export const todayIso = (now = Date.now()) => dayKey(now)
