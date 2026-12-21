// Sayısal hedef, kapasite ve olay akışı (ADR-0016) uçtan uca: ölçü tanımlanır, ölçüm ilerlemeyi belirler (biten iş oranını
// ezer), agent da yazar (kimin yazabileceği: goal-measure.test.ts); project ve agent kapasitesi plan.json'da yük olur,
// sub-project miras almaz; günlük satırları `at` taşır ve kök `events` yeniden eskiye sıralıdır.
// `just realm-test` (yerel realm); yoksa atlanır. Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { roleAgent } from './testing/agents'
import { devSession, type DevSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const ready = !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD)

type Goal = { id: string; progress: number; measure?: { unit: string; start: number; target: number; value?: number; at?: string; series: Array<{ period: string; value: number; at: string }> } }
type Plan = {
  years: Record<string, { goals: Goal[] }>; projects: Array<{ id: string; load?: { used: number; capacity: number } }>
  agents: Record<string, { load?: { used: number; capacity: number } }>
  items: Array<{ id: string; journal: Array<{ what: string; when: string; at?: string }> }>
  events: Array<{ at: string; item: string; no: number | null; who: string; what: string; project?: string }>
}

describe.skipIf(!ready)('goal measure, capacity, events (ADR-0016)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const now = new Date(), fy = String(now.getUTCFullYear()), q = `Q${Math.floor(now.getUTCMonth() / 3) + 1}`
  let admin: string, soft: string, softId: string, org: { id: string }, goal: string
  let me: DevSession

  const json = async (token: string, method: string, path: string, body?: unknown) => {
    const r = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(token === admin ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: r.status, body: (await r.json()) as Record<string, unknown> }
  }
  const plan = async () => (await json(admin, 'GET', '/plan.json')).body as unknown as Plan
  const goalOf = async () => (await plan()).years[fy]!.goals.find((g) => g.id === goal)!
  const measure = (token: string, body: unknown) => json(token, 'POST', `/goals/${fy}/${goal}/measurements`, body)

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e measure ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string } }).org
    await json(admin, 'POST', '/setup/units', { name: 'Software', lead: 'Ayşe K.' })
    await json(admin, 'POST', '/setup/units', { name: 'Sales', lead: 'Can T.' })
    await json(admin, 'POST', '/setup/lines', { name: 'Product' })
    await json(admin, 'POST', '/setup/projects', { name: 'Base' })
    await json(admin, 'POST', '/setup/projects', { name: 'Fold', parent: 'base' })
    { const r = await roleAgent(me, org.id, 'software', { app }); soft = r.token; softId = r.id }
    await json(admin, 'PATCH', `/agents/${encodeURIComponent(softId)}`, { unit: 'software' })
    goal = ((await json(admin, 'POST', '/setup/goals', { fy, line: 'product', title: 'Paying accounts', unit: 'software', target: '30 paying accounts' })).body as { key: string }).key
  }, 60_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('ölçüsü olmayan hedef ölçüm almaz; bozuk ölçü reddedilir', async () => {
    expect((await measure(admin, { value: 3 })).body).toMatchObject({ error: 'goal_not_measurable' })
    const put = (m: unknown) => json(admin, 'PUT', `/setup/goals/${fy}/${goal}`, { line: 'product', title: 'Paying accounts', measure: m })
    expect((await put({ unit: 'accounts', start: 5, target: 5 })).body).toMatchObject({ error: 'invalid_measure' })
    expect((await put({ unit: 'x'.repeat(17), target: 5 })).body).toMatchObject({ error: 'invalid_measure' })
    expect((await put({ unit: 'accounts', target: 30 })).status).toBe(200)
    // Ölçü var, ölçüm yok: ilerleme işlerden (bağlı iş yok → 0); diğer alanlar korunur.
    expect(await goalOf()).toMatchObject({ progress: 0, target: '30 paying accounts', unit: 'software', measure: { unit: 'accounts', start: 0, target: 30, series: [] } })
  })

  it('ölçüm ilerlemeyi belirler ve biten iş oranını ezer; düzeltme yeni ölçümdür', async () => {
    expect((await json(admin, 'POST', '/items', { year: fy, q, unit: 'software', title: 'Kapanan iş', goal, status: 'done' })).status).toBe(201)
    expect((await goalOf()).progress).toBe(100)
    expect((await measure(admin, { value: 'on' })).body).toMatchObject({ error: 'invalid_value' })
    expect((await measure(admin, { value: 9, at: new Date(Date.now() + 86_400_000).toISOString() })).body).toMatchObject({ error: 'invalid_at' })
    const r = await measure(admin, { value: 9, note: 'billing export' })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body).toMatchObject({ value: 9, unit: 'accounts', target: 30, progress: 30 })
    expect(await goalOf()).toMatchObject({ progress: 30, measure: { value: 9, series: [{ period: q, value: 9 }] } })
    expect((await measure(admin, { value: 12 })).status).toBe(201)
    const g = await goalOf()
    expect(g).toMatchObject({ progress: 40, measure: { value: 12 } })
    expect(g.measure!.series).toHaveLength(1)
    const list = (await json(admin, 'GET', `/goals/${fy}/${goal}/measurements`)).body as { canMeasure: boolean; measurements: Array<{ value: number; note: string }> }
    expect(list.canMeasure).toBe(true)
    expect(list.measurements.map((m) => m.value)).toEqual([9, 12])
    expect(list.measurements[0]!.note).toBe('billing export')
  })

  it('agent ölçer; olayın aktörü agent olur', async () => {
    const ok = await measure(soft, { value: 15 })
    expect(ok.status, JSON.stringify(ok.body)).toBe(201)
    expect((await goalOf()).progress).toBe(50)
    const list = (await json(admin, 'GET', `/goals/${fy}/${goal}/measurements`)).body as { measurements: Array<{ value: number; by: string }> }
    expect(list.measurements.at(-1)).toMatchObject({ value: 15, by: softId })
  })

  it('kapasite: project ve agent yükü plan.json\'da; sub-project miras almaz; sınır değildir', async () => {
    expect((await plan()).projects.find((p) => p.id === 'base')!.load).toBeUndefined()
    expect((await json(admin, 'PUT', '/projects/base/settings', { capacity: 0 })).body).toMatchObject({ error: 'invalid_capacity' })
    expect((await json(admin, 'PUT', '/projects/base/settings', { capacity: 1 })).body).toMatchObject({ own: { capacity: 1 } })
    expect((await json(admin, 'GET', '/projects/fold/settings')).body).toMatchObject({ own: { capacity: null }, effective: { capacity: null } })
    expect((await json(admin, 'PATCH', `/agents/${encodeURIComponent(softId)}`, { capacity: 2 })).body).toMatchObject({ capacity: 2, unit: 'software' })
    const mk = async (project: string) => {
      return ((await json(admin, 'POST', '/items', { year: fy, q, unit: 'software', title: `yük ${project}`, project, status: 'active' })).body as { id: string }).id
    }
    const a = await mk('base'); await mk('fold')
    // Kapasite 1, iki iş yürüyor: aşım görünür, claim yine de geçer.
    expect((await json(soft, 'POST', `/items/${a}/claim`, {})).status).toBe(201)
    const p = await plan()
    expect(p.projects.find((x) => x.id === 'base')!.load).toEqual({ used: 2, capacity: 1 })
    expect(p.projects.find((x) => x.id === 'fold')!.load).toBeUndefined()
    expect(p.agents[softId]!.load).toEqual({ used: 1, capacity: 2 })
    expect((await json(admin, 'PATCH', `/agents/${encodeURIComponent(softId)}`, { capacity: null })).body).toMatchObject({ capacity: null })
    expect((await plan()).agents[softId]!.load).toBeUndefined()
  })

  it('olay akışı: günlük satırı `at` taşır; kök `events` yeniden eskiye', async () => {
    const p = await plan()
    const line = p.items.flatMap((i) => i.journal)[0]!
    expect(line.at).toMatch(/^\d{4}-\d\d-\d\dT/)
    expect(p.events.length).toBeGreaterThan(3)
    expect(p.events.length).toBeLessThanOrEqual(100)
    expect(p.events.map((e) => e.at)).toEqual([...p.events.map((e) => e.at)].sort().reverse())
    expect(p.events.some((e) => e.project === 'base' && /claimed/.test(e.what))).toBe(true)
    expect(p.events.every((e) => p.items.some((i) => i.id === e.item))).toBe(true)
  })
})
