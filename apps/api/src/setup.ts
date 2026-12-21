// Plan kurulumu (M2'nin ilk komutları): takvim yılları, birimler, iş kolları, projeler (ADR-0006), hedefler.
// Yalnız owner/admin yazar ve okur; member iş ekleyebilecek ama yapıyı değiştiremeyecek, viewer yalnız görür.
//
// Komut = doğrula → olay. "Düzenle" aynı Defined olayını stream'in güncel sürümüyle yeniden yazar
// (fold upsert); eşzamanlı bir yazma sürüm çakışmasıyla 409 olur. Silme yok, arşiv var (ADR-0008): arşivdeki
// kayıt okunur ama yeni bağ alamaz; açık işi (ya da iş kolunun hedefi/projesi) varsa arşivlenmez, birim hariç:
// birimin açık işleri `moveTo`'ya taşınır.
//
// Anahtarlar addan türetilir (slugify) ve değişmez: ad sonradan düzenlenebilir, anahtar işlere ve
// hedeflere referans olduğu için sabit kalır.
import { Hono, type Context } from 'hono'
import { FoldBaseError, type EventCatalog, type EventShapes, type FoldBase } from '@baseworks/foldbase'
import { Calendar, FiscalYear, Goal, GoalMeasure, Line, Project, Unit, WorkItem, defaultPeriods, streamIds } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { actorOf, maySetUp } from './principal'
import { originMeta } from './origin'
import { slugify } from './slug'
import { measureOf, type Measure } from './goal-progress'

const EDITORS = new Set(['owner', 'admin'])
const OPEN = new Set(['planned', 'active'])
const LIMIT = 10_000

type Row = Record<string, unknown> & { id: string }
export const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const names = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(str).filter(Boolean)
const archived = (r: Row) => Number(r.archived ?? 0) === 1
const jsonList = <T = string>(v: unknown): T[] => {
  try { return typeof v === 'string' && v ? (JSON.parse(v) as T[]) : [] } catch { return [] }
}

/** Kurulum komutunun reddi; index'in onError'ı JSON'a çevirir. */
export class Invalid extends Error {
  constructor(readonly code: string, message: string, readonly status: 400 | 401 | 403 | 404 | 409 = 400) { super(message) }
}

const LABEL: Record<string, string> = {
  name: 'Name', title: 'Title', lead: 'Lead', sub: 'Description', owner: 'Owner', evidence: 'Evidence', desc: 'Description', reason: 'Reason',
  note: 'Note', why: 'Why', summary: 'Summary', action: 'Action', plan: 'Plan step', files: 'File', risks: 'Risk', needs: 'Need', options: 'Option', answer: 'Answer',
  text: 'Comment', ref: 'Evidence ref', via: 'Via', key: 'Key', from: 'Old person', to: 'New person', description: 'Description', target: 'Target', topic: 'Topic',
}

export function text(v: unknown, field: string, min: number, max: number): string {
  const s = str(v)
  if (s.length < min || s.length > max) {
    throw new Invalid('invalid_' + field, min > 0 ? `${LABEL[field]} must be ${min}–${max} characters` : `${LABEL[field]} can be at most ${max} characters`)
  }
  return s
}

/** Akış sürümüyle yaz: yeni stream için 0, düzenleme için güncel sürüm. */
export async function emit<S extends EventShapes>(
  fb: FoldBase, cat: EventCatalog<S>, stream: string, type: keyof S & string, payload: unknown, actor: string, expected: number,
) {
  try {
    const metadata = await originMeta(actor)   // agent olayında kim, hangi pencere (ADR-0015)
    await fb.catalog(cat).emit(stream, expected, type, payload as never, { actor, ...(metadata ? { metadata } : {}) })
  } catch (e) {
    if (e instanceof FoldBaseError && e.status === 409) throw new Invalid('conflict', 'This record just changed, reload the page', 409)
    throw e
  }
}

export const version = async (fb: FoldBase, stream: string) => (await fb.streamVersion(stream)).version

/** Addan, mevcut anahtarlarla çakışmayan bir anahtar: "Veri" → "veri", varsa "veri-2". */
function freshKey(name: string, taken: Set<string>): string {
  const base = slugify(name).slice(0, 32).replace(/-+$/, '')
  for (let n = 1; ; n++) {
    const k = n === 1 ? base : `${base}-${n}`
    if (!taken.has(k)) return k
  }
}

/** Org açılınca: o yılın takvimi varsayılan (Q1–Q4) olarak yazılır. Zaten varsa dokunmaz. */
export async function ensureFiscalYear(fb: FoldBase, fy: string, actor: string): Promise<boolean> {
  const stream = streamIds.calendar(fy)
  if ((await version(fb, stream)) > 0) return false
  await emit(fb, Calendar, stream, 'FiscalYearDefined', { fy, periods: defaultPeriods(fy), remap: {} }, actor, 0)
  return true
}

export async function readSetup(fb: FoldBase) {
  const q = (name: string, sort?: string[]) =>
    fb.query<Row>(name, { limit: LIMIT, ...(sort ? { sort } : {}) }).then((r) => r.rows)
  const [calendar, units, lines, projects, goals] = await Promise.all([
    q('clave_calendar'), q('clave_units'), q('clave_lines', ['sort_order']), q('clave_projects'), q('clave_goals'),
  ])
  return {
    years: calendar.map((c) => ({ fy: str(c.fy), periods: jsonList<{ key: string; label: string; start: string; end: string }>(c.periods) })).sort((a, b) => a.fy.localeCompare(b.fy)),
    units: units.map((u) => ({ key: str(u.slug), name: str(u.name), lead: str(u.lead), members: jsonList(u.members), archived: archived(u) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    lines: lines.map((l) => ({ key: str(l.slug), name: str(l.name), sub: str(l.sub), order: Number(l.sort_order ?? 0), archived: archived(l) })),
    projects: projects.map((p) => ({ key: str(p.slug), name: str(p.name), sub: str(p.sub), line: str(p.line) || null, repo: str(p.repo) || null, parent: str(p.parent) || null, archived: archived(p) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    goals: goals.map((g) => ({ key: str(g.slug), fy: str(g.fiscal_year), line: str(g.line), title: str(g.title), unit: str(g.unit), description: str(g.description), target: str(g.target), measure: measureOf(g), archived: archived(g) }))
      .sort((a, b) => a.fy.localeCompare(b.fy) || a.line.localeCompare(b.line) || a.title.localeCompare(b.title, 'tr')),
  }
}

/**
 * `/setup` yolları. Önünde orgScoped olmalı: orgId (tenant) ve orgRole PDP'den gelir.
 * Kullanıcının kimliği olayın actor'ı olur (`user:<sub>`).
 */
export function setupRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))
  const actor = actorOf
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>

  app.use('*', async (c, next) => {
    if (!maySetUp(c)) return c.json({ error: 'forbidden', message: 'Only owners and admins (and their agents) set up the plan' }, 403)
    return next()
  })

  app.get('/', async (c) => c.json(await readSetup(fbOf(c))))

  // Takvim: şimdilik yalnız varsayılan dönemlerle yıl eklenir; özel dönem listesi ADR-0005'in sonraki adımı.
  app.post('/years', async (c) => {
    const fy = str((await body(c)).fy)
    if (!FiscalYear.safeParse(fy).success || Number(fy) < 2000 || Number(fy) > 2100) throw new Invalid('invalid_fy', 'The year must be between 2000 and 2100')
    if (!(await ensureFiscalYear(fbOf(c), fy, actor(c)))) throw new Invalid('exists', `${fy} already exists`, 409)
    return c.json({ fy }, 201)
  })

  app.post('/units', async (c) => {
    const b = await body(c), fb = fbOf(c)
    const name = text(b.name, 'name', 2, 60)
    const { units } = await readSetup(fb)
    const key = freshKey(name, new Set(units.map((u) => u.key)))
    await emit(fb, Unit, streamIds.unit(key), 'UnitDefined', unitPayload(key, name, b), actor(c), 0)
    return c.json({ key }, 201)
  })
  app.put('/units/:key', async (c) => {
    const b = await body(c), fb = fbOf(c), key = c.req.param('key')
    const stream = streamIds.unit(key), v = await version(fb, stream)
    if (v === 0) throw new Invalid('not_found', 'No such unit', 404)
    await emit(fb, Unit, stream, 'UnitDefined', unitPayload(key, text(b.name, 'name', 2, 60), b), actor(c), v)
    return c.json({ key })
  })

  app.post('/lines', async (c) => {
    const b = await body(c), fb = fbOf(c)
    const name = text(b.name, 'name', 2, 60)
    const { lines } = await readSetup(fb)
    const key = freshKey(name, new Set(lines.map((l) => l.key)))
    const order = lines.reduce((m, l) => Math.max(m, l.order + 1), 0)
    await emit(fb, Line, streamIds.line(key), 'LineDefined', { key, name, sub: text(b.sub ?? '', 'sub', 0, 120), order }, actor(c), 0)
    return c.json({ key }, 201)
  })
  app.put('/lines/:key', async (c) => {
    const b = await body(c), fb = fbOf(c), key = c.req.param('key')
    const line = (await readSetup(fb)).lines.find((l) => l.key === key)
    const stream = streamIds.line(key), v = await version(fb, stream)
    if (!line || v === 0) throw new Invalid('not_found', 'No such business line', 404)
    await emit(fb, Line, stream, 'LineDefined',
      { key, name: text(b.name, 'name', 2, 60), sub: text(b.sub ?? '', 'sub', 0, 120), order: line.order }, actor(c), v)
    return c.json({ key })
  })

  // Proje (ADR-0006): işin "nerede"si. İş kolu verilirse tanımlı olmalı; repo bilgi amaçlı.
  app.post('/projects', async (c) => {
    const b = await body(c), fb = fbOf(c)
    const name = text(b.name, 'name', 2, 60)
    const s = await readSetup(fb)
    const key = freshKey(name, new Set(s.projects.map((p) => p.key)))
    await emit(fb, Project, streamIds.project(key), 'ProjectDefined', projectPayload(key, name, b, s, null), actor(c), 0)
    return c.json({ key }, 201)
  })
  app.put('/projects/:key', async (c) => {
    const b = await body(c), fb = fbOf(c), key = c.req.param('key')
    const stream = streamIds.project(key), v = await version(fb, stream)
    const s = await readSetup(fb), cur = s.projects.find((p) => p.key === key)
    if (v === 0 || !cur) throw new Invalid('not_found', 'No such project', 404)
    await emit(fb, Project, stream, 'ProjectDefined',
      projectPayload(key, text(b.name, 'name', 2, 60), b, s, cur), actor(c), v)
    return c.json({ key })
  })

  // Sayısal ölçü (ADR-0016): { unit, start, target }; null temizler. Ölçümler kalır, ölçü yeniden tanımlanınca yeniden okunur.
  const goalMeasure = (v: unknown) => {
    if (v === null) return null
    const m = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    const r = GoalMeasure.safeParse({ unit: str(m.unit), start: m.start ?? 0, target: m.target })
    if (!r.success) throw new Invalid('invalid_measure', 'measure needs a numeric target that differs from start, and a unit of at most 16 characters')
    return r.data
  }
  // Hedef bir mali yıla ve iş koluna aittir; ikisi de tanımlı olmalı. Sahip birim, açıklama, ölçü isteğe bağlı (ADR-0014).
  // Düzenlemede gönderilmeyen alan eski değerini korur (olay tam hali taşır).
  const goalExtras = (b: Record<string, unknown>, s: Awaited<ReturnType<typeof readSetup>>, cur?: { unit: string; description: string; target: string; measure: Measure | null }) => {
    const unit = b.unit === undefined ? (cur?.unit ?? '') : str(b.unit)
    if (unit && unit !== cur?.unit && !s.units.some((u) => u.key === unit && !u.archived)) throw new Invalid('invalid_unit', 'No such unit')
    return {
      unit,
      description: b.description === undefined ? (cur?.description ?? '') : text(b.description, 'description', 0, 500),
      target: b.target === undefined ? (cur?.target ?? '') : text(b.target, 'target', 0, 140),
      measure: b.measure === undefined ? (cur?.measure ?? null) : goalMeasure(b.measure),
    }
  }
  app.post('/goals', async (c) => {
    const b = await body(c), fb = fbOf(c)
    const title = text(b.title, 'title', 2, 140)
    const s = await readSetup(fb)
    const fy = str(b.fy), line = str(b.line)
    if (!s.years.some((y) => y.fy === fy)) throw new Invalid('invalid_fy', 'Add the year to the calendar first')
    if (!s.lines.some((l) => l.key === line && !l.archived)) throw new Invalid('invalid_line', 'No such business line')
    const extras = goalExtras(b, s)
    const key = freshKey(title, new Set(s.goals.filter((g) => g.fy === fy).map((g) => g.key)))
    await emit(fb, Goal, streamIds.goal(fy, key), 'GoalDefined', { key, fiscalYear: fy, line, title, ...extras }, actor(c), 0)
    return c.json({ key, fy }, 201)
  })
  app.put('/goals/:fy/:key', async (c) => {
    const b = await body(c), fb = fbOf(c), { fy, key } = c.req.param()
    const s = await readSetup(fb)
    const line = str(b.line), cur = s.goals.find((g) => g.fy === fy && g.key === key)
    const stream = streamIds.goal(fy, key), v = await version(fb, stream)
    if (v === 0 || !cur) throw new Invalid('not_found', 'No such goal', 404)
    if (line !== cur.line && !s.lines.some((l) => l.key === line && !l.archived)) throw new Invalid('invalid_line', 'No such business line')
    await emit(fb, Goal, stream, 'GoalDefined', { key, fiscalYear: fy, line, title: text(b.title, 'title', 2, 140), ...goalExtras(b, s, cur) }, actor(c), v)
    return c.json({ key, fy })
  })

  // ── Arşiv (ADR-0008). Engelin sayısı mesajda; arşivdeki kayıt yeniden arşivlenmez, arşivde olmayan geri alınmaz.
  const toggle = async <S extends EventShapes>(
    c: Context, cat: EventCatalog<S>, prefix: 'Unit' | 'Line' | 'Project' | 'Goal', stream: string, rec: { archived: boolean } | undefined, what: string, to: boolean,
    before?: () => Promise<void>,
  ) => {
    const fb = fbOf(c), v = await version(fb, stream)
    if (!rec || v === 0) throw new Invalid('not_found', `No such ${what}`, 404)
    if (rec.archived === to) throw new Invalid(to ? 'archived' : 'not_archived', to ? `The ${what} is already archived` : `The ${what} is not archived`, 409)
    await before?.()
    const type = `${prefix}${to ? 'Archived' : 'Restored'}` as keyof S & string
    await emit(fb, cat, stream, type, to ? { reason: text((await body(c)).reason ?? '', 'reason', 0, 200) } : {}, actor(c), await version(fb, stream))
  }
  const openItems = async (fb: FoldBase, match: (r: Row) => boolean) =>
    (await fb.query<Row>('clave_work_items', { limit: LIMIT })).rows.filter((r) => OPEN.has(str(r.status)) && match(r))

  app.post('/units/:key/archive', async (c) => {
    const fb = fbOf(c), key = c.req.param('key'), s = await readSetup(fb), moveTo = str((await body(c)).moveTo)
    let moved = 0
    await toggle(c, Unit, 'Unit', streamIds.unit(key), s.units.find((u) => u.key === key), 'unit', true, async () => {
      const open = await openItems(fb, (r) => str(r.unit) === key)
      if (!open.length) return
      if (!moveTo) throw new Invalid('has_open_items', `The unit has ${open.length} open item${open.length === 1 ? '' : 's'}; pick a unit to move them to`, 409)
      if (moveTo === key || !s.units.some((u) => u.key === moveTo && !u.archived)) throw new Invalid('invalid_unit', 'No such unit to move to')
      for (const r of open) {
        await emit(fb, WorkItem, r.id, 'WorkItemUnitChanged', { unit: moveTo, from: key, reason: 'unit_archived' }, actor(c), await version(fb, r.id))
        moved++
      }
    })
    return c.json({ key, archived: true, moved })
  })
  app.post('/units/:key/restore', async (c) => {
    const key = c.req.param('key')
    await toggle(c, Unit, 'Unit', streamIds.unit(key), (await readSetup(fbOf(c))).units.find((u) => u.key === key), 'unit', false)
    return c.json({ key, archived: false })
  })

  app.post('/lines/:key/archive', async (c) => {
    const key = c.req.param('key'), s = await readSetup(fbOf(c))
    await toggle(c, Line, 'Line', streamIds.line(key), s.lines.find((l) => l.key === key), 'business line', true, async () => {
      const g = s.goals.filter((x) => x.line === key && !x.archived).length, p = s.projects.filter((x) => x.line === key && !x.archived).length
      if (g || p) throw new Invalid('has_dependents', `This business line has ${[g && `${g} goal${g === 1 ? '' : 's'}`, p && `${p} project${p === 1 ? '' : 's'}`].filter(Boolean).join(' and ')} attached; archive them first`, 409)
    })
    return c.json({ key, archived: true })
  })
  app.post('/lines/:key/restore', async (c) => {
    const key = c.req.param('key')
    await toggle(c, Line, 'Line', streamIds.line(key), (await readSetup(fbOf(c))).lines.find((l) => l.key === key), 'business line', false)
    return c.json({ key, archived: false })
  })

  app.post('/projects/:key/archive', async (c) => {
    const fb = fbOf(c), key = c.req.param('key')
    const s = await readSetup(fb)
    await toggle(c, Project, 'Project', streamIds.project(key), s.projects.find((p) => p.key === key), 'project', true, async () => {
      const subs = s.projects.filter((p) => p.parent === key && !p.archived).length
      if (subs) throw new Invalid('has_dependents', `The project has ${subs} sub-project${subs === 1 ? '' : 's'}; archive them first`, 409)
      const n = (await openItems(fb, (r) => str(r.project) === key)).length
      if (n) throw new Invalid('has_open_items', `The project has ${n} open item${n === 1 ? '' : 's'}; move them to another project or close them first`, 409)
    })
    return c.json({ key, archived: true })
  })
  app.post('/projects/:key/restore', async (c) => {
    const key = c.req.param('key')
    const s = await readSetup(fbOf(c)), cur = s.projects.find((p) => p.key === key)
    await toggle(c, Project, 'Project', streamIds.project(key), cur, 'project', false, async () => {
      if (cur?.parent && s.projects.find((p) => p.key === cur.parent)?.archived) throw new Invalid('parent_archived', 'Restore the parent project first', 409)
    })
    return c.json({ key, archived: false })
  })

  app.post('/goals/:fy/:key/archive', async (c) => {
    const fb = fbOf(c), { fy, key } = c.req.param()
    await toggle(c, Goal, 'Goal', streamIds.goal(fy, key), (await readSetup(fb)).goals.find((g) => g.fy === fy && g.key === key), 'goal', true, async () => {
      const n = (await openItems(fb, (r) => str(r.goal) === key && str(r.fiscal_year) === fy)).length
      if (n) throw new Invalid('has_open_items', `${n} open item${n === 1 ? ' is' : 's are'} linked to this goal; link ${n === 1 ? 'it' : 'them'} elsewhere or close ${n === 1 ? 'it' : 'them'} first`, 409)
    })
    return c.json({ key, fy, archived: true })
  })
  app.post('/goals/:fy/:key/restore', async (c) => {
    const { fy, key } = c.req.param()
    await toggle(c, Goal, 'Goal', streamIds.goal(fy, key), (await readSetup(fbOf(c))).goals.find((g) => g.fy === fy && g.key === key), 'goal', false)
    return c.json({ key, fy, archived: false })
  })

  return app
}

type Setup = Awaited<ReturnType<typeof readSetup>>
/**
 * Arşivdeki iş koluna ya da project'e yeni bağ yok; projenin zaten taşıdığı (`kept`) değer kalabilir.
 * Sub-project (ADR-0012): derinlik 2. Parent top-level olmalı; sub-project'i olan project parent alamaz.
 * Düzenlemede `parent` gönderilmezse mevcut parent kalır (eski istemciler alanı bilmez).
 */
function projectPayload(key: string, name: string, b: Record<string, unknown>, s: Setup, kept: Setup['projects'][number] | null) {
  const line = str(b.line)
  if (line && line !== kept?.line && !s.lines.some((l) => l.key === line && !l.archived)) throw new Invalid('invalid_line', 'No such business line')
  const repo = text(b.repo ?? '', 'repo', 0, 200)
  const parent = 'parent' in b ? str(b.parent) : kept?.parent ?? ''
  if (parent && parent !== kept?.parent) {
    const p = s.projects.find((x) => x.key === parent)
    if (!p || p.archived) throw new Invalid('invalid_parent', 'No such parent project')
    if (parent === key) throw new Invalid('invalid_parent', 'A project cannot be its own parent')
    if (p.parent) throw new Invalid('invalid_parent', 'The parent is a sub-project; projects nest one level deep')
  }
  if (parent && s.projects.some((x) => x.parent === key)) throw new Invalid('invalid_parent', 'This project has sub-projects, so it cannot have a parent')
  return { key, name, sub: text(b.sub ?? '', 'sub', 0, 120), line: line || null, repo: repo || null, parent: parent || null }
}

function unitPayload(key: string, name: string, b: Record<string, unknown>) {
  const lead = text(b.lead ?? '', 'lead', 0, 60)
  const members = names(b.members)
  if (members.length > 200 || members.some((m) => m.length > 60)) throw new Invalid('invalid_members', 'Invalid member list')
  // Lider de ekipte sayılır (prototip ataması kişileri birimin listesinden alır).
  return { key, name, lead, members: lead && !members.includes(lead) ? [lead, ...members] : members }
}
