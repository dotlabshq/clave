// Özetler uçtan uca: güncel olmayan düğümler ve girdileri → agent yazar → plan.json; insan yazamaz.
// Stale aşağıdan yukarı: iş değişince L1 ve L0, L0 yazılınca yıl. `just realm-test` (yerel realm); yoksa atlanır.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import type { SummaryNode } from './summaries'
import { roleAgent } from './testing/agents'
import { devSession, type DevSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const ready = !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD)

describe.skipIf(!ready)('özetler (agent yazar)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  const L1 = `fy/${fy}/p/Q4/unit/platform`, L0 = `fy/${fy}/line/altyapi/p/Q4`, YEAR = `fy/${fy}`
  let admin: string, agent: string, org: { id: string }, item: string, me: DevSession
  const ids: Record<string, string> = {}

  const as = (token: string, method: string, path: string, body?: unknown) => app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(token === admin ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const stale = async (qs = '') => ((await (await as(agent, 'GET', `/summaries/stale${qs}`)).json()) as { nodes: SummaryNode[] }).nodes
  const write = (node: string, inputs_seq: number, extra: Record<string, unknown> = {}, token = agent) =>
    as(token, 'POST', '/summaries', { node, inputs_seq, text: `${node} özeti`, model: 'test', ...extra })

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e özet ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string } }).org
    await as(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    await as(admin, 'POST', '/setup/lines', { name: 'Altyapı' })
    await as(admin, 'POST', '/setup/goals', { fy, line: 'altyapi', title: 'Kesinti yarıya' })
    item = ((await (await as(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Yedekleme', goal: 'kesinti-yariya', status: 'active' })).json()) as { id: string }).id
    await as(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Hedefsiz iş' })
    await as(admin, 'POST', '/setup/projects', { name: 'Yedek', line: 'altyapi' })
    await as(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Projeli iş', project: 'yedek' })
    { const r = await roleAgent(me, org.id, 'ozetci', { app }); ids['ozetci'] = r.id; agent = r.token }
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('düğümler aşağıdan yukarı, girdileriyle; hedefsiz ve projesiz iş yalnız L1\'de', async () => {
    const nodes = await stale()
    expect(nodes.map((n) => [n.level, n.node])).toEqual([['L1', L1], ['L0', L0], ['year', YEAR]])
    const [l1, l0, year] = nodes as [SummaryNode, SummaryNode, SummaryNode]
    expect(l1.items!.map((i) => i.title).sort()).toEqual(['Hedefsiz iş', 'Projeli iş', 'Yedekleme'])
    expect(l1.items!.find((i) => i.title === 'Yedekleme')).toMatchObject({ status: 'active', goal: 'kesinti-yariya' })
    // Hedefsiz ama projeli iş projesinin iş koluna düşer (ADR-0006); ikisi de yoksa L0'da yok.
    expect(l0.items!.map((i) => i.title).sort()).toEqual(['Projeli iş', 'Yedekleme'])
    expect(l0.goals).toEqual([{ id: 'kesinti-yariya', title: 'Kesinti yarıya', progress: 0 }])
    expect(year.cells).toEqual([])
    expect(nodes.every((n) => n.stale && n.summary === null && n.inputs_seq > 0)).toBe(true)
    expect((await stale(`?level=L0&year=${fy}`)).map((n) => n.node)).toEqual([L0])
  })

  it('insan yazamaz; düğüm, inputs_seq ve alanlar doğrulanır', async () => {
    const [l1, l0] = await stale() as [SummaryNode, SummaryNode]
    expect((await write(L1, l1.inputs_seq, {}, admin)).status).toBe(403)
    expect((await write('fy/1999', 1)).status).toBe(400)
    expect((await write(L1, l1.inputs_seq + 1000)).status).toBe(400)
    expect((await write(L1, l1.inputs_seq, { progress: 50 })).status).toBe(400)
    expect((await write(L0, l0.inputs_seq, { risk: 'çok' })).status).toBe(400)
  })

  it('L1 → L0 → yıl yazılır, plan.json\'a düşer; iş değişince L1 ve L0 yeniden stale', async () => {
    const [l1, l0] = await stale() as [SummaryNode, SummaryNode]
    expect(await (await write(L1, l1.inputs_seq, { warnings: [{ text: '1 iş hedefsiz' }] })).json())
      .toEqual({ node: L1, inputs_seq: l1.inputs_seq, stale: false })
    expect((await write(L0, l0.inputs_seq, { progress: 40, risk: 'ok' })).status).toBe(201)

    // L0 hücresi yazılınca yıl onun özetini girdi olarak görür.
    const year = (await stale()).find((n) => n.node === YEAR)!
    expect(year.cells).toEqual([{ node: L0, text: `${L0} özeti`, progress: 40, risk: 'ok' }])
    expect((await write(YEAR, year.inputs_seq, { delta: ['Yedekleme başladı'] })).status).toBe(201)
    expect(await stale()).toEqual([])

    // Eski girdilerle yazmak yeni özeti ezemez.
    expect((await write(L1, l1.inputs_seq - 1)).status).toBe(409)

    const plan = (await (await as(admin, 'GET', '/plan.json')).json()) as {
      years: Record<string, { unitSummaries: Record<string, unknown>; quarters: Record<string, { cells: Record<string, unknown> }>; summary: { delta: string[] } }>
    }
    expect(plan.years[fy]!.unitSummaries['Q4/platform']).toEqual({ text: `${L1} özeti`, warnings: ['1 iş hedefsiz'] })
    expect(plan.years[fy]!.quarters.Q4!.cells.altyapi).toEqual({ text: `${L0} özeti`, progress: 40, risk: 'ok' })
    expect(plan.years[fy]!.summary.delta).toEqual(['Yedekleme başladı'])

    await as(admin, 'PUT', `/items/${item}`, { title: 'Yedekleme', goal: 'kesinti-yariya', status: 'done' })
    const again = await stale()
    expect(again.map((n) => n.node)).toEqual([L1, L0])
    expect(again[0]!.summary).toMatchObject({ text: `${L1} özeti`, inputs_seq: l1.inputs_seq })
  })
})
