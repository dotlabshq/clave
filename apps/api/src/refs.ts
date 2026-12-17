// İş referansları (ADR-0010 faz 5): bir iş `wi-<uuid>` ile, kalıcı numarasıyla (`#12`, `12`) ya da id'sinin tekil
// öneki ile (`wi-01a19`, `01a19`; en az 4 karakter) anılır. REST yolları ve MCP araçları aynı kuralla çözer.
// Belirsiz önek 409 `ambiguous_ref`, bulunamayan 404 `not_found`. Numara yalnız sayaçtan geçen işlerde (eski işler null).
import type { FoldBase } from '@baseworks/foldbase'
import { Invalid, str } from './setup'

const LIMIT = 10_000
const MIN_PREFIX = 4
type Ref = { id: string; no?: number | null }

/** Saf eşleme: satırlar + referans → satır. */
export function matchRef<T extends Ref>(rows: T[], ref: string): T {
  const r = ref.trim()
  if (!r) throw new Invalid('not_found', 'No such item', 404)
  const exact = rows.find((x) => x.id === r)
  if (exact) return exact
  const m = /^#?(\d+)$/.exec(r)
  if (m) {
    const no = Number(m[1])
    const hit = rows.find((x) => Number(x.no ?? 0) === no)
    if (!hit) throw new Invalid('not_found', `No item #${no}`, 404)
    return hit
  }
  const p = r.startsWith('wi-') ? r : `wi-${r}`
  if (p.length < 3 + MIN_PREFIX) throw new Invalid('not_found', 'No such item', 404)
  const hits = rows.filter((x) => x.id.startsWith(p))
  if (hits.length > 1) throw new Invalid('ambiguous_ref', `${r}: ${hits.length} items start with this prefix; use a longer one`, 409)
  if (hits.length === 0) throw new Invalid('not_found', 'No such item', 404)
  return hits[0]!
}

type Row = Record<string, unknown> & { id: string }
/** Referanstan read model satırı. Satırlar bir kez okunur; çağıran sürümü ayrıca sorar. */
export async function findItem(fb: FoldBase, ref: string): Promise<Row> {
  const rows = (await fb.query<Row>('clave_work_items', { limit: LIMIT })).rows
  return matchRef(rows.map((x) => ({ ...x, no: x.item_no == null ? null : Number(x.item_no) })), str(ref))
}
