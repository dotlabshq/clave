// plan.json = read model'ler + olay geçmişi → packages/schema/src/plan.schema.json sözleşmesi.
// Prototip ve web bu sözleşmeyi okur; değişikliği ADR ister (AGENTS.md kural 6).
//
// - Durum read model'lerden (clave_*), geçmiş (iş günlüğü, agent log'u, döngü çalışmaları) tek bir
//   olay okumasından türetilir: ayrı journal yoktur (DESIGN §6).
// - Sözleşmenin Türkçe enum'ları yalnız burada üretilir; olaylar İngilizcedir.
// - Dönem: sözleşme henüz `year` + `q` bekler (ADR-0005'in sözleşme adımı ayrı). period "2026/Q4" →
//   year "2026", q "Q4". Varsayılan takvim dışı anahtarlar sözleşmeye sığmaz; o işler atlanır.
import type { FoldBase, StoredEvent } from '@baseworks/foldbase'
import { TYPE_FROM_EVENT, defaultPeriods, parsePeriodRef, periodAt, periodRef, agentIdOfStream } from '@clave/schema'
import { ago, todayIso, when } from './format'
import { goalProgress, measureOf } from './goal-progress'
import { agentLoad, projectLoad } from './load'
import { requestOut } from './approvals'
import { allowed as allowedOf, type Actor } from './domain/workflow'
import { makeResolver, type Resolver } from './people-refs'
import { liveLinks } from './links'
import { clientName, teamOf, workersOf, type Held } from './workers'
import type { LiveSession } from './agents'
import { effectiveSettings, isFrozen, settingsFromRows } from './project-settings'
import { readLog, readStreamAll } from './log'

const LIMIT = 10_000 // read model sorgusu üst sınırı; olay günlüğü sayfalanır (log.ts, ADR-0017)

// Sözleşme değerleri İngilizce (ADR-0011): durum, agent türü ve döngü durumu olaydakiyle aynı; tip `periodic` → `ongoing`.
// Günlük satırları Türkçe metin olarak kalır; durumun Türkçe etiketi yalnız orada.
const STATUS_LABEL: Record<string, string> = { planned: 'planned', active: 'in progress', done: 'done', cancelled: 'cancelled' }
const RUN_RESULT: Record<string, string> = { ok: 'ok', warn: 'warn', fail: 'bad' }
const QUARTERS = new Set(defaultPeriods('2000').map((p) => p.key))
// Olay akışı (ADR-0016): son 7 günün iş olayları, en çok 100 satır.
const FEED_MS = 7 * 86_400_000, FEED_MAX = 100
const iso = (ms: number) => new Date(ms).toISOString()

// Tutan agent = sahip: lease'li durumlar ve insan beklenen durumlar (claim korunur, #64).
const HELD = new Set(['claimed', 'running', 'waiting_approval', 'waiting_input'])

type Row = Record<string, unknown> & { id: string }
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const json = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== 'string' || v === '') return fallback
  try { return JSON.parse(v) as T } catch { return fallback }
}
// Aktör ve kişi alanları görünen adla (ADR-0010 faz 3): `user:<id>` üye adına, agent adı olduğu gibi, eski ad metni olduğu gibi.
export const who = (actor: string, people: Resolver) => actor.startsWith('user:') ? people.display(actor) : actor.replace(/^agent:/, '')
const viaOut = (e: StoredEvent) => { const v = str((e.payload as { via?: unknown }).via); return v ? { via: v } : {} }
/** Okuyan (ADR-0015): `refs` kişinin `user:` referansları, `manager` sahip/yönetici (ya da onların agent'ı). */
export interface Viewer { refs: string[]; manager: boolean; live?: LiveSession }
/** Agent olayını yazan: kişi ve worker herkese; istemci yalnız kişinin kendisine, sahip ve yöneticiye. Eski olayda alan yok. */
const byOut = (e: StoredEvent, people: Resolver, viewer?: Viewer) => {
  const m = (e.metadata ?? {}) as Record<string, unknown>, person = str(m.person)
  if (!person) return {}
  const mayClient = !!viewer && (viewer.manager || viewer.refs.includes(person))
  return { by: {
    person: people.display(person), ...(str(m.worker) ? { worker: str(m.worker) } : {}), ...(str(m.project) ? { project: str(m.project) } : {}),
    ...(mayClient && str(m.client) ? { client: clientName(str(m.client)) } : {}),
  } }
}
// Geri yüklenen olayın asıl zamanı metadata'da (ADR-0009); foldbase recordedAt'i ekleme anıdır.
export const recordedAt = (e: StoredEvent) => Number(e.metadata?.recordedAt ?? e.recordedAt)
// ADR-0008: arşivdeki kayıt plan.json'da kalır (kapalı işler adını gösterir); eklemeli alan, yalnız arşivdeyse.
const arch = (r: Row) => (Number(r.archived ?? 0) === 1 ? { archived: true } : {})

/** İş stream'indeki bir olayın günlük satırı; günlükte görünmeyen olaylar için null. */
export function journalLine(e: StoredEvent, people: Resolver): string | null {
  const p = e.payload as Record<string, unknown>
  const name = (v: unknown) => people.display(str(v))
  switch (e.type) {
    case 'WorkItemCreated': return 'created'
    case 'WorkItemAssigned': return `assigned to ${name(p.owner)}${p.reviewer ? `, reviewer: ${name(p.reviewer)}` : ''}`
    case 'WorkItemClaimed': return `${p.auto ? 'lease had expired, claimed again' : 'claimed'}, ${str(p.runId)} started`
    case 'WorkItemProgressed': return `progress ${Math.round(Number(p.pct))}%${p.note ? `: ${str(p.note)}` : ''}`
    case 'WorkItemProgressNoted': return `progress ${Math.round(Number(p.pct))}% (while waiting)${p.note ? `: ${str(p.note)}` : ''}`
    case 'WorkItemStatusChanged': return `set status to "${STATUS_LABEL[str(p.status)] ?? str(p.status)}"`
    case 'WorkItemApprovalRequested': return `asked for approval (Class ${str(p.cls)}): ${str(p.why)}`
    case 'WorkItemInputRequested': return `asked a question: ${str(p.question)}`
    case 'WorkItemResumed': return `resumed${p.note ? `: ${str(p.note)}` : ''}`
    case 'WorkItemReviewRequested': return `asked for review: ${name(p.reviewer)}`
    case 'WorkItemReviewAccepted': return 'accepted the review'
    case 'WorkItemReviewSentBack': return `sent back: ${str(p.note)}`
    case 'WorkItemReturnedToHuman': return `returned to ${name(p.to)}: ${str(p.reason)}`
    case 'WorkItemReleased': return `released by ${name(p.by)}${p.reason ? `: ${str(p.reason)}` : ''}`
    case 'WorkItemHandedOff': return `handed off to ${name(p.to)}${p.note ? `: ${str(p.note)}` : ''}`
    case 'WorkItemEdited': return 'edited'
    case 'WorkItemPeriodChanged': return `moved to period ${str(p.period)}`
    case 'WorkItemLabelsSet': return (p.labels as string[]).length ? `labels: ${(p.labels as string[]).join(', ')}` : 'removed all labels'
    case 'WorkItemLeaseExpired': return 'lease expired'
    case 'WorkItemUnitChanged': return `unit ${str(p.from)} was archived, moved to unit ${str(p.unit)}`
    // Faz 4: yorum ve yapılı kanıt günlükte; kanıtın yapılı hali ayrıca `evidenceItems`.
    case 'WorkItemCommented': return `comment: ${str(p.text)}`
    case 'WorkItemNumbered': return `got number #${Number(p.no)}`
    case 'WorkItemEvidenceAdded': return `added evidence (${str(p.kind)}): ${str(p.ref)}${p.note ? ` — ${str(p.note)}` : ''}`
    default: return null
  }
}

/** plan.json günlüğün sonunu taşır (ADR-0017): işin en yeni satırları, toplam ayrıca; tamamı `GET /items/:id`'de. */
export const TAIL = 3

/**
 * `only` (ADR-0017): yalnız bu işin (ya da isteğin) satırı, tam günlüğüyle; günlük baştan değil yalnız o işin ve
 * çalışmasının stream'inden okunur. Dönen plan aynı biçimdedir; `items` tek satır (ya da dönemde değilse boş).
 */
export async function buildPlan(fb: FoldBase, now = Date.now(), people: Resolver = makeResolver([]), viewer?: Viewer, opts: { only?: string } = {}) {
  const only = opts.only
  const q = (name: string, sort?: string[]) =>
    fb.query<Row>(name, { limit: LIMIT, ...(sort ? { sort } : {}) }).then((r) => r.rows)
  const [sessions, calendar, units, lines, projects, labels, goals, agents, heartbeats, items, approvals, summaries, loops, events, links] = await Promise.all([
    viewer?.live ? fb.query<Row>('clave_sessions', { where: { ended_at: { eq: null } }, sort: ['-started_at'], limit: LIMIT }).then((r) => r.rows) : [],
    q('clave_calendar'), q('clave_units'), q('clave_lines', ['sort_order']), q('clave_projects'), q('clave_labels'), q('clave_goals'), q('clave_agents'),
    q('clave_agent_heartbeats'), q('clave_work_items'), q('clave_approvals'), q('clave_summaries'), q('clave_loops'),
    only ? Promise.resolve([] as StoredEvent[]) : readLog(fb),
    liveLinks(fb),
  ])
  if (only) {
    const row = items.find((r) => r.id === only) ?? approvals.find((a) => a.id === only), run = str(row?.run_id)
    const own = await Promise.all([readStreamAll(fb, only), ...(run ? [readStreamAll(fb, run)] : [])])
    events.push(...own.flat().sort((a, b) => a.globalSeq - b.globalSeq))
  }

  const settings = settingsFromRows(projects)
  const freezeOf = (key: string) => {
    const f = effectiveSettings(settings, key).freeze
    return isFrozen(f, now) ? { freeze: { reason: f.reason, until: f.until } } : {}
  }
  const byStream = new Map<string, StoredEvent[]>()
  for (const e of events) (byStream.get(e.streamId) ?? byStream.set(e.streamId, []).get(e.streamId)!).push(e)
  const firstSeq = (id: string) => byStream.get(id)?.[0]?.globalSeq ?? Number.MAX_SAFE_INTEGER
  const lastSeq = events.at(-1)?.globalSeq ?? 0
  // Sorgu satırları anahtara göre gelir; plan oluşma sırasını izler (kişi, hedef, agent listeleri).
  const bySeq = (rows: Row[]) => rows.sort((a, b) => firstSeq(a.id) - firstSeq(b.id))
  for (const rows of [units, goals, agents, loops]) bySeq(rows)

  // Kişi adları: olay aktörleri ve kişi alanlarındaki `user:<id>` referansları iam'dan (üye listesi yoksa).
  await people.ensure([
    ...events.flatMap((e) => [e.actor, str(e.metadata?.person)]),
    ...items.flatMap((r) => [str(r.owner), str(r.reviewer)]), ...approvals.map((a) => str(a.assignee)), ...units.map((u) => str(u.lead)),
    ...agents.map((a) => str(a.owner)), ...sessions.map((s) => str(s.person)),
  ])

  // Agent → sahibi (kişi referansı). Agent adımının istemcisini (`via`, `client`) yalnız o kişi, sahip ve yönetici görür.
  const ownerOf = new Map(agents.map((a) => [agentIdOfStream(a.id), str(a.owner)]))
  const mine = (person: string) => !!person && !!viewer?.refs.includes(person)
  const viaFor = (e: StoredEvent) => {
    if (!viewer || viewer.manager || !e.actor.startsWith('agent:')) return viaOut(e)
    return mine(str(e.metadata?.person) || ownerOf.get(e.actor.slice(6)) || '') ? viaOut(e) : {}
  }
  const held: Held[] = []
  const feed: Array<Record<string, unknown> & { _t: number; _seq: number }> = []

  // ── iş listesi: work item'lar ve onaylar, oluşma sırasıyla (prototipin #numaraları bu sırayı izler)
  const itemById = new Map(items.map((r) => [r.id, r]))
  const planItems: Array<Record<string, unknown> & { _seq: number }> = []
  for (const r of items) {
    if (only && r.id !== only) continue
    const period = parsePeriodRef(str(r.period))
    if (!period || !QUARTERS.has(period.key)) continue
    const agentState = str(r.agent_state)
    const run = str(r.run_id)
    const stream = byStream.get(r.id) ?? []
    // `via` (faz 4): adımın geldiği yüz; olayda varsa günlük satırı da taşır (eklemeli alan).
    const journal = stream
      .map((e) => ({ e, what: journalLine(e, people) }))
      .filter((x) => x.what)
      .map(({ e, what }) => {
        const t = recordedAt(e), line = { who: who(e.actor, people), what: what!, when: ago(t, now), at: iso(t) }, by = byOut(e, people, viewer)
        if (now - t <= FEED_MS) feed.push({ _t: t, _seq: e.globalSeq, at: line.at, item: r.id, no: r.item_no == null ? null : Number(r.item_no), who: line.who, what: line.what, ...(r.project ? { project: str(r.project) } : {}), ...by })
        return { ...line, ...viaFor(e), ...by }
      })
    // Yapılı kanıt (faz 4): `evidence` metni olduğu gibi kalır (ADR'nin `evidence[]`i burada `evidenceItems`).
    const evidenceItems = stream.filter((e) => e.type === 'WorkItemEvidenceAdded').map((e) => {
      const p = e.payload as { kind: string; ref: string; note?: string }
      return { kind: p.kind, ref: p.ref, note: str(p.note), who: who(e.actor, people), when: ago(recordedAt(e), now), at: iso(recordedAt(e)), ...viaFor(e), ...byOut(e, people, viewer) }
    })
    // Şu an kimde (ADR-0015): işi tutan pencere, claim'i son yazan adımdan. Tutan yoksa ve iş agent'ınsa, açık iş "stalled"
    // (türetilir, saklanmaz): lease'i dolmuş ya da geri gönderilmiştir. Sürekli işler (periodic) hep bir pencerede durmaz.
    const holder = str(r.claimed_by), holding = !!holder && HELD.has(agentState)
    const claimEv = holding ? stream.filter((e) => e.type === 'WorkItemClaimed' || e.type === 'WorkItemProgressed').at(-1) : undefined
    const waiting = agentState.startsWith('waiting_')
    if (holding) {
      const m = (claimEv?.metadata ?? {}) as Record<string, unknown>
      held.push({ item: r.id, agent: holder, unit: str(r.unit), waiting, person: str(m.person) || ownerOf.get(holder) || '', worker: str(m.worker), project: str(m.project), client: str(m.client) })
    }
    const stalled = str(r.status) === 'active' && str(r.owner_kind) === 'agent' && !agentState && str(r.type) !== 'periodic'
    planItems.push({
      ...(holding ? { working: { agent: holder, ...(claimEv ? { when: ago(recordedAt(claimEv), now), ...byOut(claimEv, people, viewer) } : {}), ...(waiting ? { waiting: true } : {}) } } : {}),
      ...(stalled ? { stalled: { when: ago(recordedAt(stream.at(-1)!), now) } } : {}),
      _seq: firstSeq(r.id),
      id: r.id, no: r.item_no == null ? null : Number(r.item_no), year: period.fy, q: period.key, unit: str(r.unit), title: str(r.title), owner: people.display(str(r.owner)),
      // Bağlar (faz 5): dir out = bu iş `from`, in = bu iş `to`; `blocks` + in + açık karşı iş = çekilemez.
      links: links.filter((l) => l.from === r.id || l.to === r.id).map((l) => ({ id: l.id, kind: l.kind, item: l.from === r.id ? l.to : l.from, dir: l.from === r.id ? 'out' : 'in' })),
      ...(r.reviewer != null ? { reviewer: people.display(str(r.reviewer)) } : {}),
      type: TYPE_FROM_EVENT[str(r.type)] ?? 'milestone', status: str(r.status) || 'planned',
      goal: str(r.goal), evidence: str(r.evidence), desc: str(r.description), pri: Number(r.pri ?? 1),
      ...(r.project ? { project: str(r.project) } : {}),
      labels: json<string[]>(r.labels, []),   // ADR-0012
      ...(agentState ? {
        agent: {
          state: agentState, progress: Math.round(Number(r.pct ?? 0)), run,
          log: (byStream.get(run) ?? []).filter((e) => e.type === 'RunCheckpoint').map((e) => str((e.payload as { step?: unknown }).step)),
        },
      } : {}),
      // ADR-0017: kesilmişse toplam yanında; alan yoksa liste tamdır.
      ...(only || journal.length <= TAIL ? { journal } : { journal: journal.slice(-TAIL), journalCount: journal.length }),
      ...(only || evidenceItems.length <= TAIL ? { evidenceItems } : { evidenceItems: evidenceItems.slice(-TAIL), evidenceCount: evidenceItems.length }),
    })
  }
  for (const a of approvals) {
    if (only && a.id !== only) continue
    const parent = itemById.get(str(a.parent))
    const period = parent && parsePeriodRef(str(parent.period))
    if (!parent || !period || !QUARTERS.has(period.key)) continue
    const decision = str(a.decision)
    planItems.push({
      _seq: firstSeq(a.id),
      id: a.id, year: period.fy, q: period.key, unit: str(parent.unit), title: str(a.title), owner: people.display(str(a.assignee)),
      type: 'approval', status: decision ? 'done' : 'active', goal: str(parent.goal), evidence: '',
      desc: str(a.description), pri: Number(a.pri ?? 3), approvalOf: parent.id, cls: str(a.cls), why: str(a.why),
      // ADR-0010: istek türü (onay/soru); web soruya cevap kutusu çizer. Sahte iş olarak kalması pano işine kadar.
      kind: str(a.kind) || 'approval',
      ...(decision ? { decision: decision === 'ok' ? 'ok' : 'reject', note: str(a.note), ...(str(a.answer) ? { answer: str(a.answer) } : {}) } : {}),
    })
  }
  planItems.sort((x, y) => x._seq - y._seq)

  // ── yıllar: takvim, hedefler + özet düğümleri (fy/<fy>, fy/<fy>/line/<l>/p/<q>, fy/<fy>/p/<q>/unit/<u>)
  const node = new Map(summaries.map((s) => [str(s.node), s]))
  // Takvimdeki yıllar da (yeni org: yıl tanımlı, henüz hedef ve iş yok).
  const fys = [...new Set([
    ...calendar.map((c) => str(c.fy)), ...planItems.map((i) => String(i.year)), ...goals.map((g) => str(g.fiscal_year)),
  ])].filter(Boolean).sort()
  const years: Record<string, unknown> = {}
  // Hedef ölçüsü (ADR-0016): son ölçüm ve dönem başına son ölçüm (harita çeyrek adalarını bundan çizer).
  const measureOut = (g: Row) => {
    const m = measureOf(g)
    if (!m) return {}
    const fy = str(g.fiscal_year), periods = defaultPeriods(fy), last = new Map<string, { value: number; at: number }>()
    const all = (byStream.get(g.id) ?? []).filter((e) => e.type === 'GoalMeasured').map((e) => e.payload as { value: number; at: number }).sort((a, b) => a.at - b.at)
    for (const x of all) {
      const d = iso(x.at).slice(0, 10), p = periods.find((q) => q.start <= d && d < q.end)
      if (p) last.set(p.key, x)
    }
    const cur = all.at(-1)
    return { measure: {
      ...m, ...(cur ? { value: cur.value, at: iso(cur.at) } : {}),
      series: periods.filter((q) => last.has(q.key)).map((q) => ({ period: q.key, value: last.get(q.key)!.value, at: iso(last.get(q.key)!.at) })),
    } }
  }
  for (const fy of fys) {
    const yearNode = node.get(`fy/${fy}`)
    const quarters: Record<string, unknown> = {}
    const unitSummaries: Record<string, unknown> = {}
    for (const { key } of defaultPeriods(fy)) {
      const cells: Record<string, unknown> = {}
      for (const l of lines) {
        const s = node.get(`fy/${fy}/line/${str(l.slug)}/p/${key}`)
        if (s) cells[str(l.slug)] = { text: str(s.text), progress: Number(s.progress ?? 0), risk: str(s.risk) || 'plan' }
      }
      quarters[key] = { cells }
      for (const u of units) {
        const s = node.get(`fy/${fy}/p/${key}/unit/${str(u.slug)}`)
        if (s) unitSummaries[`${key}/${str(u.slug)}`] = {
          text: str(s.text), warnings: json<Array<{ text: string }>>(s.warnings, []).map((w) => w.text),
        }
      }
    }
    years[fy] = {
      goals: goals.filter((g) => str(g.fiscal_year) === fy)
        .map((g) => ({
          id: str(g.slug), line: str(g.line), title: str(g.title), progress: goalProgress(g, items),
          ...(str(g.unit) ? { unit: str(g.unit) } : {}), ...(str(g.description) ? { desc: str(g.description) } : {}), ...(str(g.target) ? { target: str(g.target) } : {}),
          ...measureOut(g), ...arch(g),
        })),
      summary: { delta: json<string[]>(yearNode?.delta, []), warnings: json<unknown[]>(yearNode?.warnings, []) },
      quarters, unitSummaries,
    }
  }

  // ── org yapısı, agent'lar, döngüler
  const hb = new Map(heartbeats.map((h) => [str(h.agent), Number(h.last_heartbeat)]))
  // Yük (ADR-0016): içinde bulunulan dönemde yürüyen iş / kapasite; kapasitesi olmayan kayıtta alan yok.
  const nowAt = periodAt(todayIso(now), {}), nowPeriod = nowAt ? periodRef(nowAt.fy, nowAt.period.key) : ''
  const parentOf = (key: string) => str(projects.find((p) => str(p.slug) === key)?.parent) || null
  const loadOut = (l: ReturnType<typeof projectLoad>) => (l ? { load: l } : {})
  // Anahtar agent'ın kimliği (`ad` ya da `ad@handle`); sahibi kişinin referansı.
  const agentMap = Object.fromEntries(agents.filter((a) => !a.removed_at && str(a.state) !== 'removed').map((a) => [agentIdOfStream(a.id), {
    unit: str(a.unit), kind: str(a.kind), tools: json<string[]>(a.tools, []),
    ...(str(a.owner) ? { owner: str(a.owner), handle: str(a.handle), person: people.display(str(a.owner)) } : {}),
    ...(hb.has(agentIdOfStream(a.id)) ? { hb: ago(hb.get(agentIdOfStream(a.id))!, now) } : {}),
    ...(a.description ? { desc: str(a.description) } : {}),
    ...loadOut(agentLoad(agentIdOfStream(a.id), a.capacity, items, nowPeriod)),
  }]))
  const members = units.flatMap((u) => json<string[]>(u.members, []))
  // Seçilebilir kişiler: kurulumdaki adlar, agent'lar ve org üyeleri (adıyla); API adı referansa çözer.
  const peopleList = [...new Set([...members, ...Object.keys(agentMap), ...people.people.filter((x) => x.kind === 'human').map((x) => x.name || x.email || '')])].filter(Boolean)
  const teams = units.filter((u) => !Number(u.archived ?? 0)).map((u) => ({ key: str(u.slug), name: str(u.name), people: [str(u.lead), ...json<string[]>(u.members, [])] }))
  const open = viewer?.live ? await Promise.all(sessions.filter((s) => str(s.worker)).map(async (s) => ({
    person: str(s.person), agent: str(s.agent), worker: str(s.worker), project: str(s.project), client: str(s.client), topic: str(s.topic),
    startedAt: Number(s.started_at), lastSeen: (await viewer.live!(s.id.replace(/^ses-/, '')))?.last_seen ?? null,
  }))) : []
  const workers = workersOf({
    held, sessions: open, mine, manager: !!viewer?.manager, display: (p) => people.display(p),
    unitOf: (agent, person) => teamOf(agent, agentMap[agent]?.unit ?? '', person ? people.aliases(person) : [], teams), ago: (t) => ago(t, now),
  })
  const loopList = loops.map((l) => ({
      id: l.id.replace(/^loop-/, ''), name: str(l.name), trigger: str(l.trigger_label), agent: str(l.agent),
      scope: str(l.scope), status: str(l.status),
      runs: (byStream.get(l.id) ?? []).filter((e) => e.type === 'LoopRan').reverse().map((e) => {
        const p = e.payload as { at: number; result: string; note: string }
        return { when: when(p.at, now), r: RUN_RESULT[p.result] ?? p.result, note: p.note }
      }),
    }))

  return {
    generatedAt: new Date(now).toISOString(),
    commit: `seq ${lastSeq}`,
    today: todayIso(now),
    units: Object.fromEntries(units.map((u) => [str(u.slug), { name: str(u.name), people: json<string[]>(u.members, []), ...arch(u) }])),
    people: peopleList,
    leads: Object.fromEntries(units.map((u) => [str(u.slug), people.display(str(u.lead))])),
    lines: lines.map((l) => ({ id: str(l.slug), name: str(l.name), sub: str(l.sub), ...arch(l) })),
    // ADR-0006: eklemeli alan. parent (ADR-0012) yalnız sub-project'te; freeze (ADR-0013) yalnız etkin freeze'de (parent'tan da).
    projects: projects.map((p) => ({
      id: str(p.slug), name: str(p.name), sub: str(p.sub), line: str(p.line) || null, repo: str(p.repo) || null,
      ...(p.parent ? { parent: str(p.parent) } : {}), ...freezeOf(str(p.slug)), ...loadOut(projectLoad(str(p.slug), p.capacity, items, nowPeriod, parentOf)), ...arch(p),
    }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    // ADR-0012: scoped label registry; eklemeli alan.
    labels: labels.map((l) => ({ id: str(l.slug), color: str(l.color), description: str(l.description), ...arch(l) })).sort((a, b) => a.id.localeCompare(b.id)),
    years,
    items: planItems.map(({ _seq, ...i }) => i),
    // ADR-0010: istekler (onay + soru) ayrı liste; eklemeli alan, prototip okumaz. Sahte "onay" işleri faz 2'de kalkar.
    requests: approvals.map((a) => ({ seq: firstSeq(a.id), ...requestOut(a) })).sort((x, y) => x.seq - y.seq).map(({ seq: _s, ...r }) => r),
    agents: agentMap,
    workers,
    // ADR-0016: işler arası olay akışı, yeniden eskiye; okumada türetilir.
    events: feed.sort((a, b) => b._t - a._t || b._seq - a._seq).slice(0, FEED_MAX).map(({ _t, _seq, ...e }) => e),
    loops: loopList,
  }
}

type Plan = Awaited<ReturnType<typeof buildPlan>>

/** Her işe aktörün yapabileceği geçişler (`allowed`, ADR-0010): UI ve MCP düğmeleri yalnız bundan çizilir. */
export function planForActor(plan: Plan, actor: Actor): Plan {
  return {
    ...plan,
    items: plan.items.map((i) => {
      if (i.type === 'approval') return { ...i, allowed: [] as string[] }
      const agent = (i as { agent?: { state: string } }).agent
      const state = agent?.state ?? null
      const flow = {
        status: String(i.status), agentState: state, owner: String(i.owner) || null,
        reviewer: (i as { reviewer?: string }).reviewer ?? null, lead: plan.leads[String(i.unit)] ?? null,
        claimedBy: state && HELD.has(state) ? String(i.owner) || null : null,
      }
      return { ...i, allowed: allowedOf(actor, flow) as string[] }
    }),
  }
}

/**
 * Rolün göreceği plan. `viewer` (yatırımcı) yalnız L0/L1 ve hedefleri görür: özetler, hedefler,
 * org yapısı ve projeler (depo yolu olmadan); iş, onay, agent ve döngü yok (ROADMAP M3 kabulü). Diğer roller (owner/admin/member)
 * bütün planı görür; kullanıcı başına iş görünürlüğü kimlikler iam'a bağlanınca policy'lerle gelecek.
 */
export function planForRole(plan: Plan, role: string): Plan {
  if (role !== 'viewer') return plan
  return { ...plan, people: [], items: [], agents: {}, workers: [], events: [], loops: [], projects: plan.projects.map((p) => ({ ...p, repo: null })) }
}
