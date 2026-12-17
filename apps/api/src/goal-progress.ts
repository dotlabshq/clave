// Hedef ilerlemesi (docs/DESIGN.md "Hedef ilerlemesi"): açık bir GoalProgressReported varsa o;
// yoksa hedefe bağlı işlerden türetilir: aynı mali yılda, iptal olmayan işler içinde biten oranı.
// Hedefe bağlı iş yoksa 0. Hesap yalnız burada; plan.json ve özet girdileri aynı değeri gösterir.
type GoalRow = Record<string, unknown>
type ItemRow = Record<string, unknown>

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** Hedef satırı + iş satırları → 0–100 tam sayı. */
export function goalProgress(goal: GoalRow, items: ItemRow[]): number {
  if (goal.progress != null && goal.progress !== '') {
    const p = Number(goal.progress)
    if (Number.isFinite(p)) return Math.max(0, Math.min(100, Math.round(p)))
  }
  const slug = str(goal.slug), fy = str(goal.fiscal_year)
  const linked = items.filter((i) => str(i.goal) === slug && str(i.fiscal_year) === fy && str(i.status) !== 'cancelled')
  if (linked.length === 0) return 0
  return Math.round((100 * linked.filter((i) => str(i.status) === 'done').length) / linked.length)
}
