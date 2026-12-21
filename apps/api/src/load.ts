// Yük (ADR-0016): kapasite = aynı anda yürüyen iş sayısı; yük = içinde bulunulan dönemde yürüyen iş / kapasite.
// Saf: satırlar read model'den (clave_work_items) gelir. Kapasite sınır değildir; claim ve atama buraya bakmaz.
// "Yürüyen" = durumu `active` olup insan beklemeyen iş: panodaki "In progress" ve "Running" şeritleri.
type Row = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : '')

const WAITS = new Set(['waiting_approval', 'waiting_input', 'review'])
const HELD = new Set(['claimed', 'running'])

export interface Load { used: number; capacity: number }

/** İş şu an yürüyor mu (dönem `period`: "2026/Q4"). */
export const inWork = (item: Row, period: string) =>
  str(item.status) === 'active' && str(item.period) === period && !WAITS.has(str(item.agent_state))

/** Kapasite: tam sayı ≥ 1; yoksa null (yük yazılmaz). */
export const capacityOf = (v: unknown): number | null => {
  const n = Number(v)
  return v != null && v !== '' && Number.isInteger(n) && n >= 1 ? n : null
}

/** Project yükü: kendi işleri ve sub-project'lerinin işleri (ADR-0012 rollup). `parentOf`: project → üst project. */
export function projectLoad(key: string, capacity: unknown, items: Row[], period: string, parentOf: (p: string) => string | null): Load | null {
  const cap = capacityOf(capacity)
  if (cap === null) return null
  const used = items.filter((i) => { const p = str(i.project); return !!p && (p === key || parentOf(p) === key) && inWork(i, period) }).length
  return { used, capacity: cap }
}

/** Agent yükü: sahibi olduğu ya da şu an tuttuğu işler, bütün project'lerde. */
export function agentLoad(agent: string, capacity: unknown, items: Row[], period: string): Load | null {
  const cap = capacityOf(capacity)
  if (cap === null) return null
  const mine = (i: Row) => (str(i.owner_kind) === 'agent' && str(i.owner) === agent) || (str(i.claimed_by) === agent && HELD.has(str(i.agent_state)))
  return { used: items.filter((i) => mine(i) && inWork(i, period)).length, capacity: cap }
}
