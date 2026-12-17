// İş komutları (M2): oluştur ve düzenle. Haritanın L3 formu (prototip) bunları çağırır.
// owner/admin/member ve agent'lar yazar; viewer yalnız L0/L1 görür (planForRole), yazamaz.
//
// Değerler sözleşmeden (ADR-0011): durum planned|active|done|cancelled, tip milestone|ongoing; eski Türkçe değerler takma ad.
// Bir komut birden çok olay olabilir: oluşturma = Created (+ Assigned, + StatusChanged). Olaylar aynı
// stream'e sırayla, her biri bir önceki sürümle yazılır; araya giren bir yazma 409 olur.
//
// Dönem ve birim düzenlemede değişmez: formda yok; taşıma ayrı komut (WorkItemPeriodChanged).
import { Hono, type Context } from 'hono'
import type { FoldBase } from '@baseworks/foldbase'
import { Batch, Counter, NOTE_MAX, TYPE_TO_EVENT, WorkItem, itemStatus, itemType, streamIds } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { actorOf } from './principal'
import { Invalid, emit, readSetup, str, text, version } from './setup'
import { Denied } from './domain/claim'
import { require as requireFlow, statusTransition } from './domain/workflow'
import { actorCtx, flowItem } from './approvals'
import type { Resolver } from './people-refs'
import { findItem } from './refs'
import { applyLabels, labelsIn, readLabels } from './labels'

const WRITERS = new Set(['owner', 'admin', 'member', 'agent'])
const ADMINS = new Set(['owner', 'admin'])
const LIMIT = 10_000
const BATCH_MAX = 50
const RETRY = 5


type Body = Record<string, unknown>

function status(v: unknown) {
  const s = itemStatus(str(v) || 'planned')
  if (!s) throw new Invalid('invalid_status', 'status must be planned, active, done or cancelled')
  return s
}

/**
 * Formun ortak alanları: başlık, sahip, hedef, proje, kanıt, açıklama. Hedef o yılın hedeflerinden, proje tanımlı
 * olmalı; arşivdekine yeni bağ yok, işin zaten taşıdığı (`kept`) kalabilir (ADR-0008).
 */
async function fields(fb: FoldBase, b: Body, fy: string, people: Resolver, kept: { goal: string; project: string; owner: string } = { goal: '', project: '', owner: '' }) {
  const title = text(b.title, 'title', 1, 140)
  // Sahip referans olarak yazılır (ADR-0010 faz 3): ad/e-posta/id çözülür, bilinmeyen 400. Düzenlemede mevcut sahip
  // (referans ya da görünen adı) olduğu gibi kalır: eski ad metni üye olmasa da düşmez.
  const ownerIn = text(b.owner ?? '', 'owner', 0, 120)
  const owner = kept.owner && (ownerIn === kept.owner || ownerIn === people.display(kept.owner)) ? kept.owner : people.resolve(ownerIn, 'owner')
  const goal = str(b.goal), project = str(b.project)
  if (goal || project) {
    const s = await readSetup(fb)
    if (goal && goal !== kept.goal && !s.goals.some((g) => g.fy === fy && g.key === goal && !g.archived)) throw new Invalid('invalid_goal', `No such goal for ${fy}`)
    if (project && project !== kept.project && !s.projects.some((p) => p.key === project && !p.archived)) throw new Invalid('invalid_project', 'No such project')
  }
  return {
    title, owner, goal: goal || null, project: project || null, status: status(b.status),
    evidence: text(b.evidence ?? '', 'evidence', 0, NOTE_MAX), description: text(b.desc ?? '', 'desc', 0, 4000),
  }
}

/**
 * Kalıcı numara (ADR-0010 faz 5): `ctr-items` sayacına okunan sürümle yazılır; sürüm + 1 numaradır. Yarışta 409 →
 * yeniden okur (RETRY). Numara işten önce alınır: iş yazılamazsa numara boş kalır (sıra atlar, tekrar etmez).
 */
export async function nextNumber(fb: FoldBase, item: string, actor: string): Promise<number> {
  const stream = streamIds.counter()
  for (let i = 0; i < RETRY; i++) {
    const v = await version(fb, stream), no = v + 1
    try { await emit(fb, Counter, stream, 'ItemNumberTaken', { item, no }, actor, v); return no } catch (e) {
      if (!(e instanceof Invalid && e.code === 'conflict') || i === RETRY - 1) throw e
    }
  }
  throw new Invalid('conflict', 'Could not assign a number, try again', 409)
}

/** `/items` yolları. Önünde orgScoped olmalı (orgId, orgRole). */
export function itemRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))
  const actor = actorOf
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Body

  app.use('*', async (c, next) => {
    if (!WRITERS.has(c.get('orgRole'))) return c.json({ error: 'forbidden', message: 'Viewers cannot add items' }, 403)
    return next()
  })

  // Bir işi doğrula (olay yazmadan): toplu açmada hepsi önce doğrulanır, sonra yazılır.
  type Setup = Awaited<ReturnType<typeof readSetup>>
  const validate = async (fb: FoldBase, s: Setup, people: Resolver, b: Body) => {
    const fy = str(b.year), q = str(b.q), unit = str(b.unit)
    const year = s.years.find((y) => y.fy === fy)
    if (!year) throw new Invalid('invalid_fy', 'Add the year to the calendar first')
    if (!year.periods.some((p) => p.key === q)) throw new Invalid('invalid_period', `${fy} has no period ${q}`)
    if (!s.units.some((u) => u.key === unit && !u.archived)) throw new Invalid('invalid_unit', 'No such unit')
    const t = itemType(str(b.type) || 'milestone')
    if (!t) throw new Invalid('invalid_type', 'type must be milestone or ongoing')
    const type = TYPE_TO_EVENT[t]
    // Label'lar (ADR-0012): registry'de canlı olmalı, aynı scope'tan iki label olmaz.
    const want = labelsIn(b.labels)
    const labels = want.length ? applyLabels([], want, [], await readLabels(fb)) : []
    return { fy, q, unit, type, labels, f: await fields(fb, b, fy, people) }
  }
  const create = async (fb: FoldBase, people: Resolver, who: string, { fy, q, unit, type, labels, f }: Awaited<ReturnType<typeof validate>>) => {
    const stream = streamIds.workItem()
    const no = await nextNumber(fb, stream, who)
    let v = 0
    await emit(fb, WorkItem, stream, 'WorkItemCreated', {
      no, title: f.title, unit, period: `${fy}/${q}`, fiscalYear: fy, dueAt: null, type, goal: f.goal,
      description: f.description, evidence: f.evidence, pri: 1, project: f.project, labels,
    }, who, v++)
    if (f.owner) {
      await emit(fb, WorkItem, stream, 'WorkItemAssigned',
        { owner: f.owner, ownerKind: people.kindOf(f.owner), reviewer: null }, who, v++)
    }
    if (f.status !== 'planned') await emit(fb, WorkItem, stream, 'WorkItemStatusChanged', { status: f.status }, who, v++)
    return { id: stream, no }
  }

  app.post('/', async (c) => {
    const b = await body(c), fb = fbOf(c), who = actor(c)
    const people = await c.get('people')()
    const { id, no } = await create(fb, people, who, await validate(fb, await readSetup(fb), people, b))
    return c.json({ id, no }, 201)
  })

  // Toplu açma (faz 5): önce hepsi doğrulanır (biri bozuksa hiçbiri yazılmaz), sonra sırayla açılır. `key` verilirse
  // `batch-<key>` stream'i kaydı tutar: aynı anahtar ikinci kez aynı id'leri döner (replay), yeni iş açılmaz.
  app.post('/batch', async (c) => {
    const b = await body(c), fb = fbOf(c), who = actor(c)
    const key = text(b.key ?? '', 'key', 0, 120)
    const list = Array.isArray(b.items) ? (b.items as Body[]) : []
    if (!list.length || list.length > BATCH_MAX) throw new Invalid('invalid_items', `items must hold 1–${BATCH_MAX} items`)
    const replay = async () => {
      const ev = (await fb.readStream(streamIds.batch(key), { limit: 1 }))[0]
      return ev ? c.json({ ids: (ev.payload as { items: string[] }).items, replay: true }) : null
    }
    if (key && (await version(fb, streamIds.batch(key))) > 0) return (await replay())!
    const people = await c.get('people')(), s = await readSetup(fb)
    const checked = []
    for (const [i, it] of list.entries()) {
      try { checked.push(await validate(fb, s, people, it)) } catch (e) {
        if (e instanceof Invalid) throw new Invalid(e.code, `items[${i}]: ${e.message}`, e.status)
        throw e
      }
    }
    const ids: string[] = []
    for (const v of checked) ids.push((await create(fb, people, who, v)).id)
    if (key) {
      try { await emit(fb, Batch, streamIds.batch(key), 'ItemsBatchCreated', { key, items: ids }, who, 0) } catch (e) {
        // Aynı anahtarla yarışan ikinci istek kazandıysa onun id'leri geçerli; bu istekte açılanlar fazladan kalır (nadir).
        if (e instanceof Invalid && e.code === 'conflict') return (await replay())!
        throw e
      }
    }
    return c.json({ ids, replay: false }, 201)
  })

  // Göç (faz 5): sayaçtan önce açılmış işlere oluşma sırasıyla numara. Tekrar çalışması zararsız (numaralı iş atlanır).
  app.post('/renumber', async (c) => {
    if (!ADMINS.has(c.get('orgRole'))) throw new Invalid('forbidden', 'Only an owner or admin can run the numbering migration', 403)
    const fb = fbOf(c), who = actor(c)
    const rows = (await fb.query<Record<string, unknown> & { id: string }>('clave_work_items', { limit: LIMIT })).rows
    const first = new Map<string, number>()
    for (const e of await fb.readAll({ fromGlobalSeq: 0, limit: LIMIT })) if (!first.has(e.streamId)) first.set(e.streamId, e.globalSeq)
    const todo = rows.filter((r) => r.item_no == null).sort((a, b) => (first.get(a.id) ?? 0) - (first.get(b.id) ?? 0))
    const numbered: Array<{ id: string; no: number }> = []
    for (const r of todo) {
      const no = await nextNumber(fb, r.id, who)
      await emit(fb, WorkItem, r.id, 'WorkItemNumbered', { no }, who, await version(fb, r.id))
      numbered.push({ id: r.id, no })
    }
    return c.json({ numbered: numbered.length, skipped: rows.length - todo.length, items: numbered })
  })

  app.put('/:id', async (c) => {
    const b = await body(c), fb = fbOf(c), who = actor(c)
    const row = await findItem(fb, c.req.param('id')), id = row.id
    let v = await version(fb, id)
    if (v === 0) throw new Invalid('not_found', 'No such item', 404)
    const people = await c.get('people')()
    const f = await fields(fb, b, str(row.fiscal_year), people, { goal: str(row.goal), project: str(row.project), owner: str(row.owner) })
    // Web formunda proje yok (henüz): gövdede hiç gelmezse mevcut proje kalır.
    if (!('project' in b)) f.project = str(row.project) || null
    // Durum değişikliği akış tablosundan geçer (ADR-0010): onay/review bekleyen iş değişmez, kapatma lider/sahip/yönetici.
    const flow = await flowItem(fb, row), t = statusTransition(flow, f.status)
    if (t) {
      try { requireFlow(await actorCtx(c), flow, t) } catch (e) {
        if (e instanceof Denied) throw new Invalid(e.code, e.message, e.code === 'forbidden' ? 403 : 409)
        throw e
      }
    }

    await emit(fb, WorkItem, id, 'WorkItemEdited', {
      title: f.title, description: f.description, goal: f.goal, pri: Number(row.pri ?? 1), evidence: f.evidence,
      dueAt: row.due_at == null ? null : Number(row.due_at), project: f.project,
    }, who, v++)
    if (f.owner && f.owner !== str(row.owner)) {
      await emit(fb, WorkItem, id, 'WorkItemAssigned', {
        owner: f.owner, ownerKind: people.kindOf(f.owner), reviewer: row.reviewer == null ? null : str(row.reviewer),
      }, who, v++)
    }
    if (f.status !== str(row.status)) await emit(fb, WorkItem, id, 'WorkItemStatusChanged', { status: f.status }, who, v++)
    return c.json({ id })
  })

  return app
}
