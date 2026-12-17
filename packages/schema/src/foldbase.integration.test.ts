// Gerçek foldbase'e karşı (AGENTS.md: mock yok). `just infra` + `just schema-test`.
// FOLDBASE_SERVICE_URL / AUTH_URL / CLAVE_API_AUTH_SECRET yoksa atlanır. Her koşu kendi tenant'ında:
// projeksiyon ve policy tanımları global (aynı adla idempotent), satırlar tenant'a özel.
import { beforeAll, describe, expect, it } from 'vitest'
import { foldbaseTokenSource } from '@baseworks/auth/service-token'
import { FoldBase, FoldBaseError } from '@baseworks/foldbase'
import { ALL, policies } from './projections'
import { Approval, Calendar, Heartbeat, Summary, Unit, WorkItem, streamIds } from './events'

const url = process.env.FOLDBASE_SERVICE_URL
const authUrl = process.env.AUTH_URL
const secret = process.env.CLAVE_API_AUTH_SECRET

/** foldbase token'ı auth-service'ten, clave-api'nin kimliğiyle (aud foldbase, ES256; baseworks ADR 0013). */
const serviceToken = () => foldbaseTokenSource({ auth_url: authUrl!, client_id: 'clave-api', client_secret: secret! })

describe.skipIf(!url || !authUrl || !secret)('foldbase (gerçek sunucu)', () => {
  const tenant = `schema-test-${Date.now()}`
  let fb: FoldBase
  const asService = () => fb.withAuth({ uid: 'clave-api', role: 'service' })

  beforeAll(async () => {
    fb = new FoldBase({ baseUrl: url!, token: serviceToken(), tenant })
    for (const p of ALL) await fb.putProjection(p.def)
    for (const pol of policies) await fb.putPolicy({ ...pol })
  })

  it('bütün projeksiyonlar kayıtlı', async () => {
    const h = await fb.health()
    for (const p of ALL) expect(h.projections).toContain(p.def.name)
  })

  it('takvim: özel dönem listesi JSON olarak okunur', async () => {
    const periods = [
      { key: 'H1', label: '1. yarı', start: '2026-04-01', end: '2026-10-01' },
      { key: 'H2', label: '2. yarı', start: '2026-10-01', end: '2027-04-01' },
    ]
    await fb.catalog(Calendar).emit(streamIds.calendar('2026'), 0, 'FiscalYearDefined',
      { fy: '2026', periods, remap: {} }, { actor: 'user:admin' })
    const { rows } = await asService().query<{ id: string; fy: string; periods: string }>('clave_calendar')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.id).toBe('cal-2026')
    expect(JSON.parse(rows[0]!.periods)).toEqual(periods)
  })

  it('iş: oluştur → ata → claim yarışı → ilerleme → onay → review → kabul', async () => {
    const wi = fb.catalog(WorkItem)
    const id = streamIds.workItem()
    let v = 0
    const emit: typeof wi.emit = async (...a) => { const r = await wi.emit(...a); v = r.version; return r }

    await emit(id, v, 'WorkItemCreated', {
      title: 'Fiyat tablosu', unit: 'compute', period: '2026/H2', fiscalYear: '2026', dueAt: Date.UTC(2026, 11, 15),
      type: 'milestone', goal: null, description: '', evidence: '', pri: 2, project: null, labels: [],
    }, { actor: 'user:admin' })
    await emit(id, v, 'WorkItemAssigned', { owner: 'agent:compute', ownerKind: 'agent', reviewer: 'user:priya' }, { actor: 'user:admin' })

    // İki runner aynı sürümle claim eder: biri kazanır, öteki 409.
    const claim = (agent: string) => wi.emit(id, v, 'WorkItemClaimed',
      { agent, runId: `run-${agent}`, leaseUntil: Date.now() + 60_000, session: null }, { actor: `agent:${agent}` })
    const results = await Promise.allSettled([claim('a1'), claim('a2')])
    const won = results.filter((r) => r.status === 'fulfilled')
    const lost = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[]
    expect(won).toHaveLength(1)
    expect(lost).toHaveLength(1)
    expect(lost[0]!.reason).toBeInstanceOf(FoldBaseError)
    expect((lost[0]!.reason as FoldBaseError).status).toBe(409)
    v = (won[0] as PromiseFulfilledResult<{ version: number }>).value.version

    await emit(id, v, 'WorkItemProgressed', { pct: 42.5, leaseUntil: 2_000_000_000_000, session: null }, { actor: 'agent:a1' })
    await emit(id, v, 'WorkItemApprovalRequested', { approvalStream: 'ap-x', cls: 'B', why: 'güven 0,64', assignee: 'user:priya' }, { actor: 'clave-api' })
    let row = await getItem(id)
    expect(row).toMatchObject({ agent_state: 'waiting_approval', approval_stream: 'ap-x', pct: 42.5 })

    // ADR-0010: yanıt lease'i yeniden başlatır; leaseUntil'siz (eski) Resumed lease'i boşaltır, agent'ın sonraki heartbeat'i kurar.
    await emit(id, v, 'WorkItemResumed', { from: 'approval', leaseUntil: 2_000_000_000_000 }, { actor: 'clave-api' })
    await emit(id, v, 'WorkItemReviewRequested', { reviewer: 'user:priya', artifacts: [] }, { actor: 'agent:a1' })
    await emit(id, v, 'WorkItemReviewAccepted', { note: '' }, { actor: 'user:priya' })

    row = await getItem(id)
    expect(row).toMatchObject({
      title: 'Fiyat tablosu', unit: 'compute', period: '2026/H2', fiscal_year: '2026', due_at: Date.UTC(2026, 11, 15),
      status: 'planned', owner: 'agent:compute', owner_kind: 'agent', reviewer: 'user:priya',
      agent_state: 'done', approval_stream: null, pct: 42.5,
    })
    // Heartbeat ve Resumed lease'in yeni bitişini taşır (ADR-0007, ADR-0010).
    expect(row.lease_until).toBe(2_000_000_000_000)
  })

  it('düzenleme tam hali yazar; dönem değişikliği ayrı olay', async () => {
    const wi = fb.catalog(WorkItem)
    const id = streamIds.workItem()
    await wi.emit(id, 0, 'WorkItemCreated', {
      title: 'Eski', unit: 'data', period: '2026/H1', fiscalYear: '2026', dueAt: null, type: 'research',
      goal: 'g1', description: 'd', evidence: '', pri: 1, project: 'clave', labels: [],
    }, { actor: 'user:admin' })
    await wi.emit(id, 1, 'WorkItemEdited', { title: 'Yeni', description: 'd', goal: 'g1', pri: 3, evidence: 'pr#12', dueAt: null, project: 'clave' }, { actor: 'user:admin' })
    await wi.emit(id, 2, 'WorkItemPeriodChanged', { period: '2026/H2', fiscalYear: '2026', reason: 'moved' }, { actor: 'user:admin' })
    expect(await getItem(id)).toMatchObject({ title: 'Yeni', goal: 'g1', pri: 3, evidence: 'pr#12', period: '2026/H2', status: 'planned' })
  })

  it('onay, özet (JSON kolonlar) ve heartbeat', async () => {
    const ap = streamIds.approval()
    await fb.catalog(Approval).emit(ap, 0, 'ApprovalOpened', { parent: 'wi-x', cls: 'A', why: 'dış yayın', assignee: 'user:priya', summary: 's', title: 'Onay: yayın', description: '', pri: 3 }, { actor: 'clave-api' })
    await fb.catalog(Approval).emit(ap, 1, 'ApprovalDecided', { decision: 'ok', note: '', by: 'user:priya' }, { actor: 'user:priya' })
    const a = (await asService().query<Record<string, unknown>>('clave_approvals', { where: { id: { eq: ap } } })).rows[0]
    expect(a).toMatchObject({ decision: 'ok', decided_by: 'user:priya', cls: 'A' })

    const node = 'fy/2026/p/H2/unit/compute'
    await fb.catalog(Summary).emit(streamIds.summary(node), 0, 'SummaryWritten', {
      node, text: 'özet', delta: ['+1 iş'], warnings: [{ level: 'warn', text: 'kapasite' }], progress: 40, risk: 'warn', inputs_seq: 7, model: 'm',
    }, { actor: 'agent:summarizer' })
    const s = (await fb.withAuth({ uid: 'user:x', role: 'viewer' })
      .query<{ id: string; warnings: string; delta: string }>('clave_summaries')).rows[0]!
    expect(s.id).toBe(streamIds.summary(node))
    expect(JSON.parse(s.warnings)).toEqual([{ level: 'warn', text: 'kapasite' }])
    expect(JSON.parse(s.delta)).toEqual(['+1 iş'])

    await fb.catalog(Heartbeat).emit(streamIds.heartbeat('a1'), 0, 'AgentHeartbeat', { agent: 'a1', at: 123 }, { actor: 'agent:a1' })
    const hb = (await asService().query<Record<string, unknown>>('clave_agent_heartbeats')).rows
    expect(hb).toEqual([expect.objectContaining({ id: 'hb-a1', agent: 'a1', last_heartbeat: 123 })])
  })

  it('policy: kullanıcı yalnız sahibi/reviewer\'ı olduğu işi görür; lead hepsini', async () => {
    const all = (await asService().query('clave_work_items')).rows.length
    expect(all).toBeGreaterThanOrEqual(2)
    const priya = (await fb.withAuth({ uid: 'user:priya', role: 'member' }).query('clave_work_items')).rows
    expect(priya.every((r) => (r as { reviewer?: string }).reviewer === 'user:priya')).toBe(true)
    expect(priya.length).toBeGreaterThan(0)
    expect((await fb.withAuth({ uid: 'user:nobody', role: 'member' }).query('clave_work_items')).rows).toHaveLength(0)
    expect((await fb.withAuth({ uid: 'user:lead', role: 'lead' }).query('clave_work_items')).rows).toHaveLength(all)
  })

  it('başka tenant hiçbir satırı görmez', async () => {
    const other = fb.withTenant(`${tenant}-other`).withAuth({ uid: 'clave-api', role: 'service' })
    expect((await other.query('clave_work_items')).rows).toHaveLength(0)
  })

  it('arşiv (ADR-0008): bayrak ayrı olayla; düzenleme bayrağı değiştirmez; işin birimi taşınır', async () => {
    const u = fb.catalog(Unit), id = 'unit-arsiv'
    const def = { key: 'arsiv', name: 'Arşiv', lead: 'a', members: ['a'] }
    let v = (await u.emit(id, 0, 'UnitDefined', def, { actor: 'user:admin' })).version
    v = (await u.emit(id, v, 'UnitArchived', { reason: '' }, { actor: 'user:admin' })).version
    v = (await u.emit(id, v, 'UnitDefined', { ...def, name: 'Arşiv 2' }, { actor: 'user:admin' })).version
    const row = async () => (await asService().query<Record<string, unknown>>('clave_units', { where: { id: { eq: id } } })).rows[0]!
    expect(await row()).toMatchObject({ name: 'Arşiv 2', archived: 1 })
    await u.emit(id, v, 'UnitRestored', {}, { actor: 'user:admin' })
    expect(await row()).toMatchObject({ archived: 0 })

    const wi = fb.catalog(WorkItem), item = streamIds.workItem()
    const c = await wi.emit(item, 0, 'WorkItemCreated', {
      title: 'Taşınacak', unit: 'arsiv', period: '2026/H2', fiscalYear: '2026', dueAt: null,
      type: 'milestone', goal: null, description: '', evidence: '', pri: 1, project: null, labels: [],
    }, { actor: 'user:admin' })
    await wi.emit(item, c.version, 'WorkItemUnitChanged', { unit: 'compute', from: 'arsiv', reason: 'unit_archived' }, { actor: 'user:admin' })
    expect(await getItem(item)).toMatchObject({ unit: 'compute', title: 'Taşınacak' })
  })

  async function getItem(id: string) {
    const { rows } = await asService().query<Record<string, unknown>>('clave_work_items', { where: { id: { eq: id } } })
    expect(rows).toHaveLength(1)
    return rows[0]!
  }
})
