// İstekler (ADR-0010): agent işi tutarken onay ister ya da soru sorar; iş insan yanıtını lease'siz bekler;
// insan karar verir (ok → agent kaldığı yerden sürer, reject → iş lidere döner) ya da cevaplar (→ agent sürer).
// Sınıf `classify` ile: Class C'de istek açılmaz, agent devam eder. Kim neyi yapabilir: domain/workflow.ts.
import { Hono, type Context } from 'hono'
import type { FoldBase } from '@baseworks/foldbase'
import { Approval, NOTE_MAX, Run, WorkItem, classify, streamIds } from '@clave/schema'
import { LEASE, Denied, leaseMs } from './domain/claim'
import { require as requireFlow, type Actor, type FlowItem } from './domain/workflow'
import type { FoldBaseSource } from './foldbase'
import { actorOf } from './principal'
import { findItem } from './refs'
import { ensureHeld, viaOf } from './lease'
import { Invalid, emit, readSetup, str, text, version } from './setup'
import { isFrozen, itemSettings, knownUserRefs } from './project-settings'
import { resolvePerson } from './people-refs'

const LIMIT = 10_000
type Row = Record<string, unknown> & { id: string }
type Body = Record<string, unknown>

const list = (v: unknown, field: string): string[] =>
  (Array.isArray(v) ? v : []).slice(0, 20).map((x) => text(x, field, 1, NOTE_MAX))

/** İstek satırı, istemciye: teklif JSON'dan açılır; karar varsa yanında. */
export function requestOut(a: Row) {
  let proposal: unknown = {}
  try { proposal = JSON.parse(str(a.proposal) || '{}') } catch { /* eski kayıt */ }
  const decision = str(a.decision)
  return {
    id: a.id, item: str(a.parent), kind: str(a.kind) || 'approval', cls: str(a.cls), title: str(a.title), why: str(a.why),
    summary: str(a.summary), description: str(a.description), assignee: str(a.assignee), pri: Number(a.pri ?? 3), proposal,
    open: !decision,
    ...(decision ? { decision, note: str(a.note), answer: str(a.answer), by: str(a.decided_by) } : {}),
  }
}

/** İşin akış bağlamı: tablo için satır + biriminin lideri. */
export async function flowItem(fb: FoldBase, row: Row): Promise<FlowItem> {
  const lead = (await readSetup(fb)).units.find((u) => u.key === str(row.unit))?.lead ?? null
  return {
    status: str(row.status), agentState: str(row.agent_state) || null, owner: str(row.owner) || null,
    reviewer: str(row.reviewer) || null, lead, claimedBy: str(row.claimed_by) || null,
  }
}

/** Aktör: agent adıyla; insan `user:<id>` referansı ve adı/e-postasıyla (eski kayıtlar ad taşır, ADR-0010 faz 3). */
export async function actorCtx(c: Context): Promise<Actor> {
  const p = c.get('who')
  if (p?.kind === 'agent') return { role: 'agent', kind: 'agent', name: p.agent as string }
  const ref = `user:${p.userId}`
  const people = c.get('people') ? await c.get('people')() : null
  if (people) await people.ensure([ref])
  return { role: c.get('orgRole'), kind: 'human', name: ref, aliases: people ? people.aliases(ref) : [ref] }
}

/** `POST /items/:id/{request,ask,release}`, `GET /approvals`, `GET /inbox`, `POST /approvals/:id/{decide,answer}`. Önünde orgScoped. */
export function approvalRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Body
  const run = <T>(f: () => Promise<T>) => f().catch((e) => {
    if (e instanceof Denied) throw new Invalid(e.code, e.message, e.code === 'forbidden' ? 403 : e.code.startsWith('invalid_') ? 400 : 409)
    throw e
  })
  const loadItem = async (fb: FoldBase, id: string) => {
    const row = await findItem(fb, id)
    const v = await version(fb, row.id)
    if (v === 0) throw new Invalid('not_found', 'No such item', 404)
    return { row, v, flow: await flowItem(fb, row) }
  }
  const loadRequest = async (fb: FoldBase, id: string) => {
    const a = id.startsWith('ap-') ? (await fb.query<Row>('clave_approvals', { limit: LIMIT })).rows.find((r) => r.id === id) : undefined
    if (!a) throw new Invalid('not_found', 'No such request', 404)
    if (str(a.decision)) throw new Invalid('decided', 'The request is already decided', 409)
    return a
  }
  const wi = (fb: FoldBase, id: string, v: number, actor: string, type: string, payload: unknown) =>
    emit(fb, WorkItem, id, type as never, payload, actor, v)
  const runEvent = async (fb: FoldBase, run: string, type: 'RunCheckpoint' | 'RunEscalated' | 'RunResumed' | 'RunFinished', payload: unknown, actor: string) => {
    if (run) await emit(fb, Run, run, type, payload, actor, await version(fb, run))
  }
  // Ortak açılış: istek stream'i + iş olayı + run olayı; sıra: approval → item → run (DESIGN §6).
  const open = async (c: Context, kind: 'approval' | 'question') => run(async () => {
    const fb = fbOf(c), b = await body(c), actor = actorOf(c), p = c.get('who')
    let { row, v, flow } = await loadItem(fb, c.req.param('id') ?? '')
    // Lease'i lapse etmiş kendi işini agent isteği açarken sessizce yeniden alır (#64); başkasının işi aşağıda reddedilir.
    if (p?.kind === 'agent') {
      const h = await ensureHeld(fb, row, v, actor, p.agent as string, viaOf(b), Date.now())
      if (h.reclaimed) ({ row, v } = h), flow = await flowItem(fb, row)
    }
    const id = row.id
    requireFlow(await actorCtx(c), flow, kind === 'approval' ? 'request_approval' : 'ask')
    const why = text(b.why ?? b.question ?? '', 'why', 1, 1000)
    // Project settings (ADR-0013): işin reviewer'ı, yoksa project'in varsayılan reviewer'ı, yoksa birim lideri.
    const ps = await itemSettings(fb, str(row.project))
    let assignee = flow.reviewer ?? ps.reviewer ?? flow.lead ?? ''
    // Soru belirli birine (ADR-0013 faz 2): project'in askTargets'ında olmalı; bir agent da olabilir.
    if (kind === 'question' && str(b.to)) {
      const people = await c.get('people')()
      const to = await resolvePerson(people, str(b.to), 'to', () => knownUserRefs(fb, actor))
      if (!ps.askTargets.includes(to)) throw new Invalid('not_a_target', `${str(b.to)} is not an ask target of this project (Project settings)`, 403)
      assignee = to
    }
    const ap = streamIds.approval()
    const proposal = {
      action: text(b.action ?? '', 'action', 0, 60), plan: list(b.plan, 'plan'), files: list(b.files, 'files'),
      risks: list(b.risks, 'risks'), needs: list(b.needs, 'needs'), options: list(b.options, 'options'),
    }
    if (kind === 'approval') {
      const confidence = b.confidence === undefined ? 1 : Number(b.confidence)
      if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Invalid('invalid_confidence', 'confidence must be 0–1')
      const cls = classify(proposal.action, confidence)
      if (cls === 'C') return c.json({ id: null, cls, opened: false, message: 'Class C: no approval needed, continue' })
      // Freeze (ADR-0013): project'te (ya da parent'ında) freeze açıkken Class A istek açılmaz.
      if (cls === 'A' && isFrozen(ps.freeze)) {
        throw new Invalid('frozen', `${str(row.project)} is frozen${ps.freeze.reason ? `: ${ps.freeze.reason}` : ''}; Class A steps wait until it is lifted`, 409)
      }
      // Onaycı listesi varsa istek ilkine gider (inbox); karar listedekilerden ya da owner/admin'den.
      assignee = (cls === 'A' ? ps.approvers.classA : ps.approvers.classB)[0] ?? assignee
      await emit(fb, Approval, ap, 'ApprovalOpened', {
        parent: id, cls, why, assignee, summary: text(b.summary ?? why, 'summary', 1, 4000),
        title: text(b.title ?? str(row.title), 'title', 1, 140), description: '', pri: 1, kind, proposal,
      }, actor, 0)
      await wi(fb, id, v, actor, 'WorkItemApprovalRequested', { approvalStream: ap, cls, why, assignee })
      await runEvent(fb, str(row.run_id), 'RunEscalated', { cls, why, approvalStream: ap }, actor)
      return c.json({ id: ap, cls, opened: true, assignee }, 201)
    }
    await emit(fb, Approval, ap, 'ApprovalOpened', {
      parent: id, cls: 'B', why, assignee, summary: why, title: text(b.title ?? str(row.title), 'title', 1, 140),
      description: '', pri: 1, kind, proposal,
    }, actor, 0)
    await wi(fb, id, v, actor, 'WorkItemInputRequested', { approvalStream: ap, question: why, assignee })
    await runEvent(fb, str(row.run_id), 'RunCheckpoint', { step: `soru: ${why}`, state: {}, cost: 0 }, actor)
    return c.json({ id: ap, opened: true, assignee }, 201)
  })

  app.post('/items/:id/request', (c) => open(c, 'approval'))
  app.post('/items/:id/ask', (c) => open(c, 'question'))

  // Açık istekler (varsayılan) ya da hepsi (?all=1), açılış sırasıyla. Viewer göremez.
  app.get('/approvals', async (c) => {
    if (c.get('orgRole') === 'viewer') throw new Invalid('forbidden', 'Viewers cannot see requests', 403)
    const rows = (await fbOf(c).query<Row>('clave_approvals', { limit: LIMIT })).rows
    const all = c.req.query('all') === '1'
    return c.json({ requests: rows.map(requestOut).filter((r) => all || r.open) })
  })

  // Operatör gelen kutusu: bekleyen istekler ve review'lar. Kişi alanları ad taşıdığı sürece (faz 3) herkese hepsi.
  app.get('/inbox', async (c) => {
    const fb = fbOf(c), p = c.get('who')
    // Agent'ın inbox'ı (ADR-0013 faz 2): ona sorulmuş açık sorular; onay ve review insanın.
    if (p?.kind === 'agent') {
      const mine = (await fb.query<Row>('clave_approvals', { limit: LIMIT })).rows.map(requestOut).filter((r) => r.open && r.kind === 'question' && r.assignee === p.agent)
      return c.json({ requests: mine, reviews: [] })
    }
    const [approvals, items] = await Promise.all([
      fb.query<Row>('clave_approvals', { limit: LIMIT }).then((r) => r.rows),
      fb.query<Row>('clave_work_items', { limit: LIMIT }).then((r) => r.rows),
    ])
    const title = new Map(items.map((i) => [i.id, str(i.title)]))
    const requests = approvals.map(requestOut).filter((r) => r.open).map((r) => ({ ...r, itemTitle: title.get(r.item) ?? '' }))
    const reviews = items.filter((i) => str(i.agent_state) === 'review')
      .map((i) => ({ id: i.id, title: str(i.title), owner: str(i.owner), reviewer: str(i.reviewer), evidence: str(i.evidence) }))
    // Onay bekleyen agent'lar artık org-service'in Agents sekmesinde (#174).
    return c.json({ requests, reviews })
  })

  // Karar: yalnız insan. ok → agent sürer (lease yeniden), reject → iş lidere döner, run biter.
  app.post('/approvals/:id/decide', (c) => run(async () => {
    const fb = fbOf(c), b = await body(c), actor = actorOf(c), now = Date.now()
    const a = await loadRequest(fb, (c.req.param('id') ?? ''))
    if (str(a.kind) === 'question') throw new Invalid('is_question', 'This is a question: reply with answer')
    const { row, v, flow } = await loadItem(fb, str(a.parent))
    // Project onaycıları (ADR-0013): sınıfın listesi doluysa karar yalnız listedekilerin ve owner/admin'in.
    const me = await actorCtx(c), ap = (await itemSettings(fb, str(row.project))).approvers
    const listed = str(a.cls) === 'A' ? ap.classA : ap.classB
    if (listed.length && me.kind === 'human' && !['owner', 'admin'].includes(me.role)) {
      if (!listed.some((r) => [me.name, ...(me.aliases ?? [])].includes(r))) throw new Invalid('forbidden', `Only the project's Class ${str(a.cls)} approvers decide this request`, 403)
    } else requireFlow(me, flow, 'decide')
    const decision = b.decision === 'ok' || b.decision === 'reject' ? b.decision : null
    if (!decision) throw new Invalid('invalid_decision', 'decision must be ok or reject')
    const note = text(b.note ?? '', 'note', decision === 'reject' ? 1 : 0, 1000)
    await emit(fb, Approval, a.id, 'ApprovalDecided', { decision, note, by: actor, answer: '' }, actor, await version(fb, a.id))
    if (decision === 'ok') {
      const leaseUntil = now + leaseMs(b.lease_sec ?? LEASE.defaultSec)
      await wi(fb, row.id, v, actor, 'WorkItemResumed', { from: 'approval', ...(note ? { note } : {}), leaseUntil })
      await runEvent(fb, str(row.run_id), 'RunResumed', { fromCheckpoint: str(a.id) }, actor)
      return c.json({ id: a.id, decision, item: row.id, state: 'running', leaseUntil })
    }
    const to = flow.reviewer ?? flow.lead ?? ''
    await wi(fb, row.id, v, actor, 'WorkItemReturnedToHuman', { to, reason: note })
    await runEvent(fb, str(row.run_id), 'RunFinished', { result: 'failed', artifacts: [], cost: 0 }, actor)
    return c.json({ id: a.id, decision, item: row.id, state: 'failed', owner: to })
  }))

  // Cevap: yalnız insan; agent kaldığı yerden sürer, cevap işin günlüğünde.
  app.post('/approvals/:id/answer', (c) => run(async () => {
    const fb = fbOf(c), b = await body(c), actor = actorOf(c), now = Date.now()
    const a = await loadRequest(fb, (c.req.param('id') ?? ''))
    if (str(a.kind) !== 'question') throw new Invalid('is_approval', 'This is an approval request: use decide')
    const { row, v, flow } = await loadItem(fb, str(a.parent))
    // Sorunun atandığı kişi ya da agent da cevaplar (ADR-0013 faz 2); gerisi akış tablosundan (reviewer, lider, owner/admin).
    const me = await actorCtx(c)
    if (![me.name, ...(me.aliases ?? [])].includes(str(a.assignee))) requireFlow(me, flow, 'answer')
    const answer = text(b.answer, 'answer', 1, 4000)
    await emit(fb, Approval, a.id, 'ApprovalDecided', { decision: 'ok', note: '', by: actor, answer }, actor, await version(fb, a.id))
    const leaseUntil = now + leaseMs(b.lease_sec ?? LEASE.defaultSec)
    await wi(fb, row.id, v, actor, 'WorkItemResumed', { from: 'input', note: answer, leaseUntil })
    return c.json({ id: a.id, item: row.id, state: 'running', leaseUntil })
  }))

  // Devir (ADR-0013 faz 2): işi tutan agent ya da owner/admin, project'in handoffTargets'ındaki birine verir. İnsan beklenen
  // (onay, soru, review) ya da kapalı işte devir yok. Claim ve lease düşer; yeni sahip agent ise işi kendisi çeker.
  app.post('/items/:id/handoff', (c) => run(async () => {
    const fb = fbOf(c), b = await body(c), actor = actorOf(c), p = c.get('who')
    const { row, v, flow } = await loadItem(fb, c.req.param('id') ?? '')
    const me = await actorCtx(c), holder = p?.kind === 'agent' && flow.claimedBy === p.agent
    if (!holder && !['owner', 'admin'].includes(me.role)) throw new Invalid('forbidden', 'Only the agent holding the item, or an owner or admin, hands it off', 403)
    const state = flow.agentState ?? flow.status
    if (['waiting_approval', 'waiting_input', 'review'].includes(state)) throw new Invalid('waiting', `The item is waiting for a person (${state})`, 409)
    if (['done', 'cancelled'].includes(flow.status)) throw new Invalid('closed', 'The item is closed', 409)
    const people = await c.get('people')()
    const to = await resolvePerson(people, str(b.to), 'to', () => knownUserRefs(fb, me.name))
    if (!to) throw new Invalid('invalid_to', 'to is required')
    const ps = await itemSettings(fb, str(row.project))
    if (!ps.handoffTargets.includes(to)) throw new Invalid('not_a_target', `${str(b.to)} is not a handoff target of this project (Project settings)`, 403)
    const note = text(b.note ?? '', 'note', 0, NOTE_MAX)
    await wi(fb, row.id, v, actor, 'WorkItemHandedOff', { from: str(row.owner) || actor, to, toKind: people.kindOf(to), note, ...viaOf(b) })
    await runEvent(fb, str(row.run_id), 'RunFinished', { result: 'done', artifacts: [], cost: 0 }, actor)
    return c.json({ id: row.id, owner: to, ownerKind: people.kindOf(to) })
  }))

  // Serbest bırakma (#273): onay ya da cevap bekleyen iş kimsenin önüne düşmediyse (atanan yok) ya da istek yanıtlanıp iş
  // sürmediyse (iki ayrı yazma) owner/admin işi agent'tan alır. Açık istek geri çekilir (reject + not), run biter, iş açık
  // kalır: insan iptal eder, kapatır, devreder ya da agent yeniden claim eder. Sıra: approval → item → run (DESIGN §6).
  app.post('/items/:id/release', (c) => run(async () => {
    const fb = fbOf(c), b = await body(c), actor = actorOf(c)
    const { row, v, flow } = await loadItem(fb, c.req.param('id') ?? '')
    requireFlow(await actorCtx(c), flow, 'release')
    const reason = text(b.reason ?? '', 'reason', 0, NOTE_MAX)
    const ap = str(row.approval_stream)
    const open = ap ? (await fb.query<Row>('clave_approvals', { limit: LIMIT })).rows.find((r) => r.id === ap && !str(r.decision)) : undefined
    if (open) {
      const note = `Withdrawn: the item was released${reason ? ` (${reason})` : ''}`
      await emit(fb, Approval, open.id, 'ApprovalDecided', { decision: 'reject', note, by: actor, answer: '' }, actor, await version(fb, open.id))
    }
    const from = flow.agentState as 'waiting_approval' | 'waiting_input'
    await wi(fb, row.id, v, actor, 'WorkItemReleased', { from, by: actor, reason, ...viaOf(b) })
    await runEvent(fb, str(row.run_id), 'RunFinished', { result: 'failed', artifacts: [], cost: 0 }, actor)
    return c.json({ id: row.id, released: true, from, withdrawn: open ? open.id : null, status: str(row.status) })
  }))

  return app
}
