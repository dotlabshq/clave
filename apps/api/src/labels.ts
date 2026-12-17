// Scoped label'lar (ADR-0012): registry (`lbl-<key>`) ve işin label kümesi. Key `kind::bug` biçiminde; scope son `::`'dan
// öncesi (`kind`, `team::infra`), `::` yoksa scope yok. Bir işte scope başına tek label (GitLab kuralı): aynı scope'tan
// yenisi eskisini düşürür. Label yetki taşımaz; yalnız filtre, rapor ve routing için.
//
// Registry'yi owner, admin ve agent yazar (agent planı da yönetir, ADR-0010); member ve agent işe label koyar.
// İş olayı `WorkItemLabelsSet` tam kümeyi taşır: fold küme farkı hesaplayamaz (ADR-0004).
import { Hono, type Context } from 'hono'
import type { FoldBase } from '@baseworks/foldbase'
import { DEFAULT_LABELS, EXAMPLE_AREA_LABELS, Label, LabelKey, WorkItem, streamIds } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { actorOf } from './principal'
import { findItem } from './refs'
import { Invalid, emit, str, text, version } from './setup'

const LIMIT = 10_000
const DEFINERS = new Set(['owner', 'admin', 'agent'])
const WRITERS = new Set(['owner', 'admin', 'member', 'agent'])
const COLOR = /^#[0-9a-f]{6}$/i
const MAX_PER_ITEM = 20

type Row = Record<string, unknown> & { id: string }
export type LabelRow = { key: string; color: string; description: string; archived: boolean }

export async function readLabels(fb: FoldBase): Promise<LabelRow[]> {
  return (await fb.query<Row>('clave_labels', { limit: LIMIT })).rows
    .map((r) => ({ key: str(r.slug), color: str(r.color), description: str(r.description), archived: Number(r.archived ?? 0) === 1 }))
    .sort((a, b) => a.key.localeCompare(b.key))
}

/** `kind::bug` → `kind`; `team::infra::oncall` → `team::infra`; `urgent` → null. */
export function scopeOf(key: string): string | null {
  const i = key.lastIndexOf('::')
  return i < 0 ? null : key.slice(0, i)
}

/** JSON metin kolonu ya da dizi → label listesi. */
export const labelList = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map(str).filter(Boolean)
  try { return typeof v === 'string' && v ? (JSON.parse(v) as string[]) : [] } catch { return [] }
}

/**
 * Mevcut kümeye `remove` sonra `add` uygulanır. Eklenen label registry'de canlı olmalı (`kept`: işin zaten taşıdığı arşivli
 * label kalabilir); aynı istekte aynı scope'tan iki label 400. Scope'u dolu olan eski label düşer. Çıktı sıralı.
 */
export function applyLabels(current: string[], add: string[], remove: string[], registry: LabelRow[]): string[] {
  const byKey = new Map(registry.map((l) => [l.key, l]))
  const scopes = new Set<string>()
  for (const k of add) {
    const l = byKey.get(k)
    if (!l) throw new Invalid('unknown_label', `No such label: ${k}`)
    if (l.archived && !current.includes(k)) throw new Invalid('archived', `The label ${k} is archived`, 409)
    const s = scopeOf(k)
    if (s !== null) {
      if (scopes.has(s)) throw new Invalid('label_scope_conflict', `Only one ${s}:: label can be set at a time`)
      scopes.add(s)
    }
  }
  const drop = new Set(remove)
  let out = current.filter((k) => !drop.has(k))
  for (const k of add) {
    const s = scopeOf(k)
    out = out.filter((x) => x !== k && (s === null || scopeOf(x) !== s))
    out.push(k)
  }
  if (out.length > MAX_PER_ITEM) throw new Invalid('too_many_labels', `An item can carry at most ${MAX_PER_ITEM} labels`)
  return out.sort()
}

/** `label` süzgeci: tam key ya da `scope::*` (o scope'un herhangi bir label'ı). */
export function matchLabel(labels: string[], q: string): boolean {
  if (q.endsWith('::*')) { const s = q.slice(0, -3); return labels.some((k) => scopeOf(k) === s) }
  return labels.includes(q)
}

const strings = (v: unknown, field: string): string[] => {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Invalid(`invalid_${field}`, `${field} must be a list of label keys`)
  return (v as string[]).map((x) => x.trim()).filter(Boolean)
}
export const labelsIn = (v: unknown) => strings(v, 'labels')

/** `/labels` (registry) ve `PUT /items/:id/labels`. Önünde orgScoped. */
export function labelRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>
  const definer = (c: Context) => { if (!DEFINERS.has(c.get('orgRole'))) throw new Invalid('forbidden', 'Only owners, admins and agents define labels', 403) }
  const fields = (b: Record<string, unknown>) => {
    const color = str(b.color)
    if (color && !COLOR.test(color)) throw new Invalid('invalid_color', 'color must look like #a1b2c3')
    return { color: color.toLowerCase(), description: text(b.description ?? '', 'description', 0, 200) }
  }
  const existing = async (fb: FoldBase, key: string) => {
    const stream = streamIds.label(key), v = await version(fb, stream)
    const rec = (await readLabels(fb)).find((l) => l.key === key)
    if (v === 0 || !rec) throw new Invalid('not_found', 'No such label', 404)
    return { stream, v, rec }
  }

  app.get('/labels', async (c) => c.json(await readLabels(fbOf(c))))

  app.post('/labels', async (c) => {
    definer(c)
    const b = await body(c), fb = fbOf(c), key = str(b.key).toLowerCase()
    if (!LabelKey.safeParse(key).success) throw new Invalid('invalid_key', 'key must be lowercase parts of a–z, 0–9 and -, joined by :: (e.g. kind::bug)')
    const stream = streamIds.label(key)
    if ((await version(fb, stream)) > 0) throw new Invalid('exists', `${key} already exists`, 409)
    await emit(fb, Label, stream, 'LabelDefined', { key, ...fields(b) }, actorOf(c), 0)
    return c.json({ key }, 201)
  })
  // Başlangıç seti (#144): yalnız akışı hiç olmayan anahtarlar eklenir; var olana ve arşivliye dokunulmaz (geri açmaz,
  // üzerine yazmaz). İkinci çağrı hiçbir şey eklemez. `area: true` örnek area::* label'larını da ekler.
  app.get('/labels/defaults', (c) => c.json({ labels: DEFAULT_LABELS, area: EXAMPLE_AREA_LABELS }))
  app.post('/labels/defaults', async (c) => {
    definer(c)
    const b = await body(c), fb = fbOf(c)
    const set = [...DEFAULT_LABELS, ...(b.area === true || b.area === 'on' || b.area === 'true' ? EXAMPLE_AREA_LABELS : [])]
    const added: string[] = []
    for (const l of set) {
      const stream = streamIds.label(l.key)
      if ((await version(fb, stream)) > 0) continue
      await emit(fb, Label, stream, 'LabelDefined', { key: l.key, color: l.color, description: l.description }, actorOf(c), 0)
      added.push(l.key)
    }
    return c.json({ added, skipped: set.length - added.length })
  })
  app.put('/labels/:key', async (c) => {
    definer(c)
    const fb = fbOf(c), key = c.req.param('key'), { stream, v } = await existing(fb, key)
    await emit(fb, Label, stream, 'LabelDefined', { key, ...fields(await body(c)) }, actorOf(c), v)
    return c.json({ key })
  })
  for (const to of [true, false]) {
    app.post(`/labels/:key/${to ? 'archive' : 'restore'}`, async (c) => {
      definer(c)
      const fb = fbOf(c), key = c.req.param('key'), { stream, v, rec } = await existing(fb, key)
      if (rec.archived === to) throw new Invalid(to ? 'archived' : 'not_archived', to ? 'The label is already archived' : 'The label is not archived', 409)
      await emit(fb, Label, stream, to ? 'LabelArchived' : 'LabelRestored',
        to ? { reason: text((await body(c)).reason ?? '', 'reason', 0, 200) } : {}, actorOf(c), v)
      return c.json({ key, archived: to })
    })
  }

  // İşin label'ları: add ve remove; sonuç kümesi değişmezse olay yazılmaz.
  app.put('/items/:id/labels', async (c) => {
    if (!WRITERS.has(c.get('orgRole'))) throw new Invalid('forbidden', 'Viewers cannot label items', 403)
    const fb = fbOf(c), b = await body(c)
    const row = await findItem(fb, c.req.param('id'))
    const current = labelList(row.labels)
    const next = applyLabels(current, strings(b.add, 'add'), strings(b.remove, 'remove'), await readLabels(fb))
    if (next.join('\n') !== current.join('\n')) {
      await emit(fb, WorkItem, row.id, 'WorkItemLabelsSet', { labels: next }, actorOf(c), await version(fb, row.id))
    }
    return c.json({ id: row.id, labels: next })
  })

  return app
}
