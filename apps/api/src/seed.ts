// data/plan.mock.json → foldbase olayları. `just seed` (FOLDBASE_* ortamı).
//
// Mock, plan.json sözleşmesinin bir anlık görüntüsüdür; burada onu üreten olaylar yazılır ki
// /plan.json read model'den aynı planı kursun. Her olay schema'nın zod şemasıyla doğrulanır.
// Olay günlüğü yalnız eklemeli: tenant doluysa hiçbir şey yazılmaz (yeniden seed = yeni tenant
// ya da `just infra-reset`). Göreli zamanlar ("2m ago", "yesterday 15:40"; eski Türkçe biçimler de) seed anına göre çözülür.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { EventCatalog, EventShapes, FoldBase } from '@baseworks/foldbase'
import { AGENT_KIND_ALIASES, Agent, Approval, Goal, Heartbeat, LOOP_STATUS_ALIASES, Line, Loop, Project, Run, Summary, TYPE_TO_EVENT, Unit, WorkItem, itemStatus, itemType, streamIds } from '@clave/schema'
import { registerDefinitions } from './foldbase'

export type Mock = {
  units: Record<string, { name: string; people: string[] }>
  leads: Record<string, string>
  lines: Array<{ id: string; name: string; sub?: string }>
  projects?: Array<{ id: string; name: string; sub?: string; line?: string | null; repo?: string | null; load?: { used: number; capacity: number } }>
  years: Record<string, {
    goals: Array<{ id: string; line: string; title: string; progress: number; measure?: { unit: string; start: number; target: number; series: Array<{ value: number; at: string }> } }>
    summary: { delta: string[]; warnings: Array<{ level: 'warn' | 'bad'; text: string }> }
    quarters: Record<string, { cells: Record<string, { text: string; progress: number; risk: 'ok' | 'warn' | 'bad' | 'plan' }> }>
    unitSummaries: Record<string, { text: string; warnings: string[] }>
  }>
  items: Array<{
    id: string; year: string; q: string; unit: string; title: string; owner: string; reviewer?: string
    type: string; status: string // sözleşme değerleri (ADR-0011); eski Türkçe değerler de okunur
    goal?: string; project?: string; evidence?: string; desc?: string; pri?: number
    agent?: { state: string; progress: number; run: string; log: string[] }
    approvalOf?: string; cls?: 'A' | 'B' | 'C'; why?: string
  }>
  agents: Record<string, { unit: string; kind: string; tools: string[]; hb?: string; desc?: string; load?: { used: number; capacity: number } }>
  loops: Array<{ id: string; name: string; trigger: string; agent: string; scope: string; status: string; runs: Array<{ when: string; r: string; note: string }> }>
}

const KINDS = new Set(['unit', 'worker', 'research', 'periodic'])
const kindOf = (k: string) => { const v = AGENT_KIND_ALIASES[k] ?? k; return (KINDS.has(v) ? v : 'worker') as 'unit' | 'worker' | 'research' | 'periodic' }
const isApproval = (t: string) => t === 'approval' || t === 'onay'
const RESULT: Record<string, 'ok' | 'warn' | 'fail'> = { ok: 'ok', warn: 'warn', bad: 'fail' }
// İngilizce etiketler (mock artık İngilizce); eski Türkçe etiketler de okunur.
const CRON: Record<string, string> = {
  'Fri 17:00': '0 17 * * 5', 'Mon 07:00': '0 7 * * 1', 'daily 06:00': '0 6 * * *', '1st of the month': '0 0 1 * *',
  'Cuma 17:00': '0 17 * * 5', 'Pzt 07:00': '0 7 * * 1', 'her gün 06:00': '0 6 * * *', "ayın 1'i": '0 0 1 * *',
}
const MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthOf = (m: string) => { const en = MONTHS_EN.indexOf(m.slice(0, 3)); return en >= 0 ? en : MONTHS_TR.indexOf(m) }
const TZ_OFFSET_MS = 3 * 3_600_000 // Europe/Istanbul (sabit +03)

const AGO_UNIT: Record<string, number> = {
  s: 1e3, sec: 1e3, m: 60e3, min: 60e3, h: 3600e3, d: 86400e3, day: 86400e3, days: 86400e3,
  sn: 1e3, dk: 60e3, sa: 3600e3, saat: 3600e3, gün: 86400e3,
}
/** "12s ago" / "3m ago" / "2 days ago" (eski: "12 sn önce", "3 dk önce") → epoch ms. */
function parseAgo(s: string, now: number): number {
  const m = /^(\d+)\s*(days|day|sec|min|sn|dk|saat|sa|gün|s|m|h|d)\b/u.exec(s)
  if (!m) return now
  return now - Number(m[1]) * AGO_UNIT[m[2]!]!
}

/** "today 09:12", "yesterday 15:40", "16 Oct 17:00", "Oct 16 17:00", "1 Oct" (eski: "bugün", "dün", "16 Eki") → epoch ms (İstanbul saati). */
function parseWhen(s: string, now: number): number {
  const local = new Date(now + TZ_OFFSET_MS)
  const at = (y: number, mo: number, d: number, h = 0, mi = 0) => Date.UTC(y, mo, d, h, mi) - TZ_OFFSET_MS
  const time = /(\d{1,2}):(\d{2})/.exec(s)
  const [h, mi] = time ? [Number(time[1]), Number(time[2])] : [0, 0]
  const y = local.getUTCFullYear(), mo = local.getUTCMonth(), d = local.getUTCDate()
  if (s.startsWith('today') || s.startsWith('bugün')) return at(y, mo, d, h, mi)
  if (s.startsWith('yesterday') || s.startsWith('dün')) return at(y, mo, d - 1, h, mi)
  const dm = /^(\d{1,2}) (\p{L}+)/u.exec(s), md = /^(\p{L}+) (\d{1,2})\b/u.exec(s)
  const [day, month] = dm ? [Number(dm[1]), monthOf(dm[2]!)] : md ? [Number(md[2]), monthOf(md[1]!)] : [0, -1]
  if (month < 0) throw new Error(`seed: tarih çözülemedi: "${s}"`)
  return at(y, month, day, h, mi)
}

function parseTrigger(label: string) {
  const sched = /^(?:Schedule|Zamanlama) · (.+)$/.exec(label)
  if (sched) return { kind: 'schedule' as const, cron: CRON[sched[1]!] ?? sched[1]! }
  if (/GitHub/i.test(label)) return { kind: 'webhook' as const, source: 'github' }
  if (/without a goal|hedefsiz/i.test(label)) return { kind: 'event' as const, streamType: 'work_item', type: 'WorkItemCreated', where: { goal: null } }
  return { kind: 'event' as const, streamType: 'work_item', type: 'WorkItemCreated' }
}

const runStream = (run: string) => `run-${run.replace(/^run[_-]/, '')}`

export async function seed(mock: Mock, fb: FoldBase, now = Date.now()) {
  await registerDefinitions(fb)
  const firstLine = mock.lines[0]
  if (!firstLine) throw new Error('seed: mock\'ta iş kolu yok')
  if ((await fb.streamVersion(streamIds.line(firstLine.id))).version > 0) return { skipped: true as const, events: 0 }

  const versions = new Map<string, number>()
  let count = 0
  async function emit<S extends EventShapes>(
    cat: EventCatalog<S>, stream: string, type: keyof S & string, payload: unknown, actor: string,
  ) {
    const r = await fb.catalog(cat).emit(stream, versions.get(stream) ?? 0, type, payload as never, { actor })
    versions.set(stream, r.version)
    count++
  }

  // Org yapısı
  for (const [i, l] of mock.lines.entries()) {
    await emit(Line, streamIds.line(l.id), 'LineDefined', { key: l.id, name: l.name, sub: l.sub ?? '', order: i }, 'user:seed')
  }
  for (const p of mock.projects ?? []) {
    await emit(Project, streamIds.project(p.id), 'ProjectDefined', { key: p.id, name: p.name, sub: p.sub ?? '', line: p.line ?? null, repo: p.repo ?? null }, 'user:seed')
    // ADR-0016: kapasite project ayarıdır; diğer ayarlar boş (varsayılan).
    if (p.load) await emit(Project, streamIds.project(p.id), 'ProjectSettingsChanged', {
      lead: null, reviewer: null, askTargets: null, handoffTargets: null, approvers: { classA: null, classB: null }, freeze: null, memory: null, capacity: p.load.capacity,
    }, 'user:seed')
  }
  for (const [key, u] of Object.entries(mock.units)) {
    await emit(Unit, streamIds.unit(key), 'UnitDefined', { key, name: u.name, lead: mock.leads[key] ?? '', members: u.people }, 'user:seed')
  }
  for (const [name, a] of Object.entries(mock.agents)) {
    await emit(Agent, streamIds.agent(name), 'AgentRegistered',
      { name, unit: a.unit, kind: kindOf(a.kind), tools: a.tools, description: a.desc ?? '' }, 'user:seed')
    if (a.load) await emit(Agent, streamIds.agent(name), 'AgentCapacitySet', { capacity: a.load.capacity, by: 'user:seed', at: now }, 'user:seed')
    if (a.hb) await emit(Heartbeat, streamIds.heartbeat(name), 'AgentHeartbeat', { agent: name, at: parseAgo(a.hb, now) }, `agent:${name}`)
  }

  // Yıllar: hedefler ve özet düğümleri (summarize'ın yazacağı olaylar)
  const summary = (node: string, p: Record<string, unknown>) =>
    emit(Summary, streamIds.summary(node), 'SummaryWritten', { node, text: '', inputs_seq: 0, model: 'mock', ...p }, 'agent:Summarizer')
  for (const [fy, y] of Object.entries(mock.years)) {
    for (const g of y.goals) {
      await emit(Goal, streamIds.goal(fy, g.id), 'GoalDefined', {
        key: g.id, fiscalYear: fy, line: g.line, title: g.title,
        ...(g.measure ? { measure: { unit: g.measure.unit, start: g.measure.start, target: g.measure.target } } : {}),
      }, 'user:seed')
      await emit(Goal, streamIds.goal(fy, g.id), 'GoalProgressReported', { progress: g.progress }, 'agent:Summarizer')
      for (const m of g.measure?.series ?? []) await emit(Goal, streamIds.goal(fy, g.id), 'GoalMeasured', { value: m.value, at: Date.parse(m.at), note: '' }, 'agent:Summarizer')
    }
    await summary(`fy/${fy}`, { delta: y.summary.delta, warnings: y.summary.warnings })
    for (const [q, { cells }] of Object.entries(y.quarters)) {
      for (const [line, c] of Object.entries(cells)) {
        await summary(`fy/${fy}/line/${line}/p/${q}`, { text: c.text, progress: c.progress, risk: c.risk })
      }
    }
    for (const [key, s] of Object.entries(y.unitSummaries)) {
      const [q, unit] = key.split('/')
      await summary(`fy/${fy}/p/${q}/unit/${unit}`, { text: s.text, warnings: s.warnings.map((text) => ({ level: 'warn', text })) })
    }
  }

  // İşler, mock sırasıyla (prototipin #numaraları sırayı izler). Onay, üst işinden sonra gelmeli.
  const seeded = new Set<string>()
  for (const it of mock.items) {
    const lead = `user:${mock.leads[it.unit] ?? 'seed'}`
    if (isApproval(it.type)) {
      const parent = mock.items.find((p) => p.id === it.approvalOf)
      if (!parent || !seeded.has(parent.id)) throw new Error(`seed: ${it.id} onayının üst işi ${it.approvalOf} önce gelmeli`)
      const ap = `ap-${it.id}`
      const cls = it.cls ?? 'B', why = it.why ?? ''
      await emit(Approval, ap, 'ApprovalOpened', {
        parent: `wi-${parent.id}`, cls, why, assignee: it.owner, summary: it.desc ?? '', title: it.title, description: it.desc ?? '',
        pri: it.pri ?? 3,
      }, `agent:${parent.owner}`)
      await emit(WorkItem, `wi-${parent.id}`, 'WorkItemApprovalRequested', { approvalStream: ap, cls, why, assignee: it.owner }, 'user:clave-api')
      if (parent.agent) await emit(Run, runStream(parent.agent.run), 'RunEscalated', { cls, why, approvalStream: ap }, `agent:${parent.owner}`)
      continue
    }
    const wi = `wi-${it.id}`
    await emit(WorkItem, wi, 'WorkItemCreated', {
      title: it.title, unit: it.unit, period: `${it.year}/${it.q}`, fiscalYear: it.year, dueAt: null,
      type: TYPE_TO_EVENT[itemType(it.type) ?? 'milestone'], goal: it.goal || null, description: it.desc ?? '', evidence: it.evidence ?? '', pri: it.pri ?? 1,
      project: it.project ?? null,
    }, lead)
    const isAgent = !!mock.agents[it.owner]
    await emit(WorkItem, wi, 'WorkItemAssigned', { owner: it.owner, ownerKind: isAgent ? 'agent' : 'human', reviewer: it.reviewer ?? null }, lead)
    const status = itemStatus(it.status) ?? 'planned'
    if (status !== 'planned') await emit(WorkItem, wi, 'WorkItemStatusChanged', { status }, lead)
    if (it.agent) {
      const a = it.agent, run = runStream(a.run), agent = `agent:${it.owner}`
      await emit(WorkItem, wi, 'WorkItemClaimed', { agent: it.owner, runId: run, leaseUntil: now + 30 * 86_400_000 }, agent)
      await emit(Run, run, 'RunStarted', { item: wi, agent: it.owner, tools: mock.agents[it.owner]?.tools ?? [] }, agent)
      for (const step of a.log) await emit(Run, run, 'RunCheckpoint', { step, state: {}, cost: 0 }, agent)
      if (a.state !== 'claimed') await emit(WorkItem, wi, 'WorkItemProgressed', { pct: a.progress }, agent)
      if (a.state === 'review' || a.state === 'done') {
        await emit(WorkItem, wi, 'WorkItemReviewRequested', { reviewer: it.reviewer ?? mock.leads[it.unit] ?? '', artifacts: [] }, agent)
      }
      if (a.state === 'done') {
        await emit(WorkItem, wi, 'WorkItemReviewAccepted', { note: '' }, `user:${it.reviewer ?? mock.leads[it.unit]}`)
        await emit(Run, run, 'RunFinished', { result: 'done', artifacts: [], cost: 0 }, agent)
      }
    }
    seeded.add(it.id)
  }

  // Döngüler ve çalışma geçmişleri (eskiden yeniye)
  for (const l of mock.loops) {
    const stream = `loop-${l.id}`
    await emit(Loop, stream, 'LoopDefined',
      { name: l.name, trigger: parseTrigger(l.trigger), triggerLabel: l.trigger, agent: l.agent, scope: l.scope, instructions: '' }, 'user:seed')
    const status = (LOOP_STATUS_ALIASES[l.status] ?? l.status) as 'active' | 'paused' | 'waiting_approval'
    if (status && status !== 'active') await emit(Loop, stream, 'LoopStatusChanged', { status }, 'user:seed')
    for (const r of [...l.runs].reverse()) {
      await emit(Loop, stream, 'LoopRan', { at: parseWhen(r.when, now), result: RESULT[r.r] ?? 'ok', note: r.note, itemsTouched: [] }, `agent:${l.agent}`)
    }
  }
  return { skipped: false as const, events: count }
}

/** Mock veri: PLAN_MOCK_PATH (imajda) ya da repodaki data/plan.mock.json. */
export function loadMock(): Mock {
  const file = process.env.PLAN_MOCK_PATH ?? fileURLToPath(new URL('../../../data/plan.mock.json', import.meta.url))
  return JSON.parse(readFileSync(file, 'utf8')) as Mock
}
