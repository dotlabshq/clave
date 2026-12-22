// İş ayrıntısı ve plan.json'da günlüğün sonu uçtan uca (ADR-0017): plan.json işin son 3 satırını ve toplamını taşır,
// GET /items/:id tamamını (id, #numara ya da önekle) aynı süzgeçlerle verir; bilinmeyen iş 404.
// `just realm-test` (yerel realm); yoksa atlanır. Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { TAIL } from './plan'
import { roleAgent } from './testing/agents'
import { devSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const ready = !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD)

type Entry = { who: string; what: string; at: string }
type PlanItem = { id: string; no: number | null; allowed: string[]; journal: Entry[]; journalCount?: number; evidenceItems: unknown[]; evidenceCount?: number }

describe.skipIf(!ready)('iş ayrıntısı ve günlüğün sonu (ADR-0017)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  let admin: string, agent: string, org: { id: string }
  const as = (token: string, method: string, path: string, body?: unknown) => app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(token === admin ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = async <T = Record<string, unknown>>(token: string, method: string, path: string, body?: unknown) => {
    const r = await as(token, method, path, body)
    return { status: r.status, body: (await r.json()) as T }
  }

  beforeAll(async () => {
    const me = await devSession(); admin = me.token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e detay ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string } }).org
    await as(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    agent = (await roleAgent(me, org.id, 'a1', { app })).token
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('plan.json son satırları ve toplamı taşır; /items/:id tamamını', async () => {
    const id = ((await json<{ id: string }>(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Uzun geçmiş' })).body).id
    for (let n = 1; n <= 6; n++) expect((await json(admin, 'POST', `/items/${id}/comment`, { text: `not ${n}` })).status).toBe(201)
    for (let n = 1; n <= 5; n++) expect((await json(admin, 'POST', `/items/${id}/evidence`, { kind: 'url', ref: `https://example.com/${n}` })).status).toBe(201)

    const plan = (await json<{ items: PlanItem[] }>(admin, 'GET', '/plan.json')).body
    const p = plan.items.find((i) => i.id === id)!
    expect(p.journal).toHaveLength(TAIL)
    expect(p.journal.at(-1)!.what).toContain('added evidence')
    expect(p.journalCount).toBeGreaterThan(TAIL)
    expect(p.evidenceItems).toHaveLength(TAIL)
    expect(p.evidenceCount).toBe(5)

    const r = await json<{ item: PlanItem; events: Array<{ item: string }> }>(admin, 'GET', `/items/${id}`)
    expect(r.status).toBe(200)
    expect(r.body.item.journal).toHaveLength(p.journalCount!)
    expect(r.body.item.journalCount).toBeUndefined()
    expect(r.body.item.evidenceItems).toHaveLength(5)
    const line = (e: Entry) => [e.at, e.what]   // `when` göreli ("1s ago"), karşılaştırılmaz
    expect(r.body.item.journal.slice(-TAIL).map(line)).toEqual(p.journal.map(line))
    expect(r.body.item.allowed).toEqual(p.allowed)
    expect(r.body.events.length).toBeGreaterThan(0)
    expect(r.body.events.every((e) => e.item === id)).toBe(true)

    // #numara ve önekle de; ajan kendi `allowed`ını alır.
    expect((await json<{ item: PlanItem }>(admin, 'GET', `/items/%23${p.no}`)).body.item.id).toBe(id)
    expect((await json<{ item: PlanItem }>(admin, 'GET', `/items/${id.slice(3, 14)}`)).body.item.id).toBe(id)
    const ag = await json<{ item: PlanItem }>(agent, 'GET', `/items/${id}`)
    expect(ag.status).toBe(200)
    expect(ag.body.item.allowed).toContain('claim')
  })

  it('kısa geçmiş kesilmez; bilinmeyen iş 404', async () => {
    const id = ((await json<{ id: string }>(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Kısa' })).body).id
    const p = (await json<{ items: PlanItem[] }>(admin, 'GET', '/plan.json')).body.items.find((i) => i.id === id)!
    expect(p.journalCount).toBeUndefined()
    expect(p.evidenceCount).toBeUndefined()
    expect((await json(admin, 'GET', '/items/wi-01a0000000000000000000000000')).status).toBe(404)
    expect((await json(admin, 'GET', '/items/%2399999')).status).toBe(404)
  })
})
