// Hedef ilerlemesi (docs/DESIGN.md "Hedef ilerlemesi", ADR-0016). Sıra:
//  1. sayısal ölçüsü ve en az bir ölçümü varsa: (son − start) / (target − start);
//  2. açık bir GoalProgressReported varsa o;
//  3. yoksa hedefe bağlı işlerden: aynı mali yılda, iptal olmayan işler içinde biten oranı. Bağlı iş yoksa 0.
// Hesap yalnız burada; plan.json ve özet girdileri aynı değeri gösterir.
type GoalRow = Record<string, unknown>
type ItemRow = Record<string, unknown>

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const clamp = (p: number) => Math.max(0, Math.min(100, Math.round(p)))

export interface Measure { unit: string; start: number; target: number }

/** Satırdaki `measure` (JSON metin ya da nesne) → ölçü; yoksa ya da bozuksa null. */
export function measureOf(goal: GoalRow): Measure | null {
  let m: unknown = goal.measure
  if (typeof m === 'string') { try { m = m ? JSON.parse(m) : null } catch { m = null } }
  if (!m || typeof m !== 'object') return null
  const { unit, start, target } = m as Record<string, unknown>
  const s = Number(start ?? 0), t = Number(target)
  return Number.isFinite(s) && Number.isFinite(t) && s !== t ? { unit: str(unit), start: s, target: t } : null
}

/** Ölçüm değeri → 0–100; azalan hedefte (target < start) de aynı formül. */
export const measuredProgress = (m: Measure, value: number) => clamp((100 * (value - m.start)) / (m.target - m.start))

/** Hedef satırı + iş satırları → 0–100 tam sayı. */
export function goalProgress(goal: GoalRow, items: ItemRow[]): number {
  const m = measureOf(goal)
  if (m && goal.measured_value != null && goal.measured_value !== '') {
    const v = Number(goal.measured_value)
    if (Number.isFinite(v)) return measuredProgress(m, v)
  }
  if (goal.progress != null && goal.progress !== '') {
    const p = Number(goal.progress)
    if (Number.isFinite(p)) return clamp(p)
  }
  const slug = str(goal.slug), fy = str(goal.fiscal_year)
  const linked = items.filter((i) => str(i.goal) === slug && str(i.fiscal_year) === fy && str(i.status) !== 'cancelled')
  if (linked.length === 0) return 0
  return Math.round((100 * linked.filter((i) => str(i.status) === 'done').length) / linked.length)
}
