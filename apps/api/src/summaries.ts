// Özetler (DESIGN §1): iç düğümlerin metnini yalnız agent'lar yazar (AGENTS.md kural 5), `SummaryWritten` olarak.
// Agent önce güncel olmayan düğümleri ve altlarındaki işleri çeker, özeti yazar; LLM agent'ın kendisidir.
//
// Düğümler ve girdileri (girdilerin son globalSeq'i = düğümün `inputs_seq`'i):
//   L1    fy/<fy>/p/<q>/unit/<u>        o dönemin ve birimin işleri
//   L0    fy/<fy>/line/<l>/p/<q>        o dönemde hedefi (yoksa projesi, ADR-0006) o iş koluna bağlı işler + hedefler
//   year  fy/<fy>                       yılın L0 hücre özetleri + hedefleri
// Stale: özet yok ya da özetin inputs_seq'i girdilerinkinden küçük. L0'ı yazmak yılı, işi değiştirmek L1 ve
// L0'ı stale yapar; sıra aşağıdan yukarı. Hedefi ve iş kollu projesi olmayan iş L0'a düşmez, L1'de görünür.
// Bilinen sınır: başka döneme taşınan iş eski düğümünü stale yapmaz (yalnız şimdiki dönemine sayılır).
import { Hono, type Context } from 'hono'
import type { FoldBase } from '@baseworks/foldbase'
import { Summary, defaultPeriods, parsePeriodRef, streamIds } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { goalProgress } from './goal-progress'
import { actorOf } from './principal'
import { Invalid, emit, str, text, version } from './setup'

const READERS = new Set(['owner', 'admin', 'member', 'agent'])
const LIMIT = 10_000
const QUARTERS = new Set(defaultPeriods('2000').map((p) => p.key))
const RISKS = new Set(['ok', 'warn', 'bad', 'plan'])
const LEVELS = ['L1', 'L0', 'year'] as const

type Row = Record<string, unknown> & { id: string }
type Level = (typeof LEVELS)[number]
type Brief = { id: string; title: string; status: string; owner: string; goal: string | null; project: string | null; evidence: string; desc: string }
export interface SummaryNode {
  node: string; level: Level; fy: string; q?: string; unit?: string; line?: string
  inputs_seq: number; stale: boolean
  summary: { text: string; inputs_seq: number; model: string } | null
  items?: Brief[]; goals?: Array<{ id: string; title: string; progress: number }>
  cells?: Array<{ node: string; text: string; progress: number | null; risk: string | null }>
}

/** Bütün özet düğümleri, aşağıdan yukarı (L1, L0, yıl); yalnız altında iş olanlar. */
export async function summaryNodes(fb: FoldBase): Promise<SummaryNode[]> {
  const q = (name: string) => fb.query<Row>(name, { limit: LIMIT }).then((r) => r.rows)
  const [items, allGoals, projects, units, lines, sums, events] = await Promise.all([
    q('clave_work_items'), q('clave_goals'), q('clave_projects'), q('clave_units'), q('clave_lines'), q('clave_summaries'),
    fb.readAll({ fromGlobalSeq: 0, limit: LIMIT }),
  ])
  // ADR-0008: arşivdeki birim ve iş kolunun düğümü yok, arşivdeki hedef girdi değil; kapalı işler yine iş koluna düşer.
  const isArchived = (r: Row) => Number(r.archived ?? 0) === 1
  const goals = allGoals.filter((g) => !isArchived(g))
  const gone = new Set([...units.filter(isArchived).map((u) => `unit/${str(u.slug)}`), ...lines.filter(isArchived).map((l) => `line/${str(l.slug)}`)])
  const last = new Map<string, number>()
  for (const e of events) last.set(e.streamId, Math.max(last.get(e.streamId) ?? 0, e.globalSeq))
  const seq = (...streams: string[]) => Math.max(0, ...streams.map((s) => last.get(s) ?? 0))
  const sumOf = new Map(sums.map((s) => [str(s.node), s]))
  const goalLine = new Map(allGoals.map((g) => [`${str(g.fiscal_year)}/${str(g.slug)}`, str(g.line)]))
  // Sub-project'in iş kolu yoksa parent'ınki (ADR-0012).
  const ownLine = new Map(projects.map((p) => [str(p.slug), str(p.line)]))
  const projectLine = new Map(projects.map((p) => [str(p.slug), str(p.line) || ownLine.get(str(p.parent)) || '']))

  const out: SummaryNode[] = []
  const push = (n: Omit<SummaryNode, 'stale' | 'summary'>) => {
    if ((n.unit && gone.has(`unit/${n.unit}`)) || (n.line && gone.has(`line/${n.line}`))) return
    const s = sumOf.get(n.node)
    const summary = s ? { text: str(s.text), inputs_seq: Number(s.inputs_seq ?? 0), model: str(s.model) } : null
    out.push({ ...n, stale: !summary || summary.inputs_seq < n.inputs_seq, summary })
  }
  const brief = (r: Row): Brief => ({
    id: r.id, title: str(r.title), status: str(r.status), owner: str(r.owner),
    goal: str(r.goal) || null, project: str(r.project) || null, evidence: str(r.evidence), desc: str(r.description).slice(0, 400),
  })

  // İşleri dönemine göre grupla; varsayılan takvim dışı dönemler plan.json'a da girmez.
  const placed = items.flatMap((r) => {
    const p = parsePeriodRef(str(r.period))
    return p && QUARTERS.has(p.key) ? [{ r, fy: p.fy, q: p.key }] : []
  })
  const key = (...parts: string[]) => parts.join('\u0000')
  const group = <T>(xs: T[], k: (x: T) => string | null) => {
    const m = new Map<string, T[]>()
    for (const x of xs) { const kk = k(x); if (kk !== null) (m.get(kk) ?? m.set(kk, []).get(kk)!).push(x) }
    return m
  }

  for (const [k, xs] of group(placed, (x) => key(x.fy, x.q, str(x.r.unit)))) {
    const [fy, q, unit] = k.split('\u0000') as [string, string, string]
    push({ node: `fy/${fy}/p/${q}/unit/${unit}`, level: 'L1', fy, q, unit, inputs_seq: seq(...xs.map((x) => x.r.id)), items: xs.map((x) => brief(x.r)) })
  }
  const lineOf = (x: (typeof placed)[number]) =>
    (x.r.goal ? goalLine.get(`${x.fy}/${str(x.r.goal)}`) : projectLine.get(str(x.r.project))) || null
  const cellsByFy = new Map<string, string[]>()
  for (const [k, xs] of group(placed, (x) => { const l = lineOf(x); return l ? key(x.fy, x.q, l) : null })) {
    const [fy, q, line] = k.split('\u0000') as [string, string, string]
    const lineGoals = goals.filter((g) => str(g.fiscal_year) === fy && str(g.line) === line)
    const node = `fy/${fy}/line/${line}/p/${q}`
    ;(cellsByFy.get(fy) ?? cellsByFy.set(fy, []).get(fy)!).push(node)
    push({
      node, level: 'L0', fy, q, line, inputs_seq: seq(...xs.map((x) => x.r.id), ...lineGoals.map((g) => g.id)),
      items: xs.map((x) => brief(x.r)),
      goals: lineGoals.map((g) => ({ id: str(g.slug), title: str(g.title), progress: goalProgress(g, items) })),
    })
  }
  for (const fy of [...new Set(placed.map((x) => x.fy))].sort()) {
    const cells = cellsByFy.get(fy) ?? []
    const yearGoals = goals.filter((g) => str(g.fiscal_year) === fy)
    push({
      node: `fy/${fy}`, level: 'year', fy,
      inputs_seq: seq(...cells.map((c) => streamIds.summary(c)), ...yearGoals.map((g) => g.id)),
      goals: yearGoals.map((g) => ({ id: str(g.slug), title: str(g.title), progress: goalProgress(g, items) })),
      cells: cells.flatMap((c) => {
        const s = sumOf.get(c)
        return s ? [{ node: c, text: str(s.text), progress: s.progress == null ? null : Number(s.progress), risk: str(s.risk) || null }] : []
      }),
    })
  }
  return out.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.node.localeCompare(b.node))
}

/** En çok 10 kısa satır. */
function lines(v: unknown, field: string): string[] {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > 10) throw new Invalid('invalid_' + field, `${field} must be a list of at most 10 lines`)
  return v.map((x) => text(x, field, 1, 200))
}

/** `/summaries` yolları. Önünde orgScoped olmalı (orgId, orgRole). */
export function summaryRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))

  app.use('*', async (c, next) => {
    if (!READERS.has(c.get('orgRole'))) return c.json({ error: 'forbidden', message: 'Viewers cannot see summary inputs' }, 403)
    return next()
  })

  // ?year=2026&level=L1|L0|year&all=1 (all: güncel olanlar da)
  app.get('/stale', async (c) => {
    const year = c.req.query('year'), level = c.req.query('level'), all = c.req.query('all') === '1'
    const nodes = (await summaryNodes(fbOf(c)))
      .filter((n) => (all || n.stale) && (!year || n.fy === year) && (!level || n.level === level))
    return c.json({ nodes })
  })

  app.post('/', async (c) => {
    if (c.get('who')?.kind !== 'agent') {
      return c.json({ error: 'forbidden', message: 'Only agents write summaries' }, 403)
    }
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const fb = fbOf(c), nodeId = str(b.node)
    const node = (await summaryNodes(fb)).find((n) => n.node === nodeId)
    if (!node) throw new Invalid('invalid_node', 'No such summary node (it needs items under it)')
    const inputs = Number(b.inputs_seq)
    if (!Number.isInteger(inputs) || inputs < 0 || inputs > node.inputs_seq) {
      throw new Invalid('invalid_inputs_seq', `inputs_seq must be the value you read (now ${node.inputs_seq})`)
    }
    if (node.summary && inputs < node.summary.inputs_seq) {
      throw new Invalid('conflict', 'This node already has a summary written from newer inputs', 409)
    }
    let progress: number | null = null, risk: string | null = null
    if (b.progress !== undefined || b.risk !== undefined) {
      if (node.level !== 'L0') throw new Invalid('invalid_field', 'progress and risk are only for L0 cells')
      if (b.progress !== undefined) {
        progress = Number(b.progress)
        if (!Number.isFinite(progress) || progress < 0 || progress > 100) throw new Invalid('invalid_progress', 'progress must be 0–100')
      }
      if (b.risk !== undefined) {
        risk = str(b.risk)
        if (!RISKS.has(risk)) throw new Invalid('invalid_risk', 'risk must be ok, warn, bad or plan')
      }
    }
    const warnings = b.warnings === undefined ? [] : Array.isArray(b.warnings) && b.warnings.length <= 10
      ? b.warnings.map((w) => {
        const x = (w ?? {}) as Record<string, unknown>
        const level = str(x.level) || 'warn'
        if (level !== 'warn' && level !== 'bad') throw new Invalid('invalid_warnings', 'Warning level must be warn or bad')
        return { level, text: text(x.text, 'warnings', 1, 200) }
      })
      : (() => { throw new Invalid('invalid_warnings', 'warnings must be a list of at most 10 entries') })()

    const stream = streamIds.summary(node.node)
    await emit(fb, Summary, stream, 'SummaryWritten', {
      node: node.node, text: text(b.text, 'text', 1, 1200), delta: lines(b.delta, 'delta'), warnings,
      progress, risk, inputs_seq: inputs, model: text(b.model, 'model', 1, 60),
    }, actorOf(c), await version(fb, stream))
    return c.json({ node: node.node, inputs_seq: inputs, stale: inputs < node.inputs_seq }, 201)
  })

  return app
}
