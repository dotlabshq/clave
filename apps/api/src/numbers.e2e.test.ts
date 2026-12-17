// Kalıcı numara, referanslar, toplu açma ve bağlar uçtan uca (ADR-0010 faz 5). `just realm-test` (yerel realm); yoksa atlanır.
// Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { WorkItem, streamIds } from '@clave/schema'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { roleAgent } from './testing/agents'
import { devSession, type DevSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const ready = !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD)

type PlanItem = { id: string; no: number | null; title: string; status: string; owner: string; links: Array<{ id: string; kind: string; item: string; dir: string }>; journal: Array<{ what: string }> }

describe.skipIf(!ready)('numara, referans, toplu açma, bağlar (ADR-0010 faz 5)', () => {
  const fbSource = foldbaseFromEnv()
  const app = createApp(fbSource, { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  let admin: string, a1: string, org: { id: string }
  // Agent kimliği ad@handle: handle kaydeden kişinin (admin), ilk kayıttan okunur.
  // Agent kimliği ad@handle (iam'ın), rol agent'ının token'ından (#174).
  const ids: Record<string, string> = {}
  const ID = (n: string) => ids[n]!
  let me: DevSession
  const base = { year: fy, q: 'Q4', unit: 'platform' }

  const as = (token: string, method: string, path: string, body?: unknown) => app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(token === admin ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = async (token: string, method: string, path: string, body?: unknown) => {
    const r = await as(token, method, path, body)
    return { status: r.status, body: (await r.json()) as Record<string, unknown> }
  }
  const items = async () => ((await (await as(admin, 'GET', '/plan.json')).json()) as { items: PlanItem[] }).items
  const item = async (id: string) => (await items()).find((i) => i.id === id)!

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e numara ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string } }).org
    await as(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    { const r = await roleAgent(me, org.id, 'a1', { app }); ids['a1'] = r.id; a1 = r.token }
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('numara 1\'den artar; iş #numara, tam id ve tekil önekle anılır; belirsiz önek 409', async () => {
    const r1 = await json(admin, 'POST', '/items', { ...base, title: 'Birinci' })
    const r2 = await json(admin, 'POST', '/items', { ...base, title: 'İkinci' })
    expect(r1.body).toMatchObject({ id: expect.stringMatching(/^wi-/), no: 1 })
    expect(r2.body).toMatchObject({ no: 2 })
    const id1 = r1.body.id as string, id2 = r2.body.id as string
    expect((await item(id1)).no).toBe(1)
    expect((await json(admin, 'PUT', '/items/%232', { title: 'İkinci (düzenli)', status: 'planned' })).status).toBe(200)
    expect((await item(id2)).title).toBe('İkinci (düzenli)')
    expect((await json(a1, 'POST', '/items/2/claim', {})).status).toBe(201)
    expect((await item(id2)).owner).toBe(ID('a1'))
    expect((await json(a1, 'POST', `/items/${id1.slice(0, 7)}/comment`, { text: 'önek' })).body).toMatchObject({ error: 'ambiguous_ref' })
    expect((await json(a1, 'POST', `/items/${id1.slice(3, -2)}/comment`, { text: 'önek' })).status).toBe(201)
    expect((await json(a1, 'POST', '/items/%2399/comment', { text: 'yok' })).status).toBe(404)
  }, 30_000)

  it('toplu açma: biri bozuksa hiçbiri açılmaz; key ile tekrar aynı id\'leri döner', async () => {
    const before = (await items()).length
    const bad = await json(admin, 'POST', '/items/batch', { items: [{ ...base, title: 'A' }, { ...base, title: '', }] })
    expect(bad.body).toMatchObject({ error: 'invalid_title', message: expect.stringMatching(/^items\[1\]/) })
    expect((await items()).length).toBe(before)
    const ok = await json(admin, 'POST', '/items/batch', { key: 'toplu-1', items: [{ ...base, title: 'A' }, { ...base, title: 'B', owner: 'Ayşe K.' }] })
    expect(ok.status).toBe(201)
    expect(ok.body).toMatchObject({ replay: false, ids: [expect.stringMatching(/^wi-/), expect.stringMatching(/^wi-/)] })
    const again = await json(admin, 'POST', '/items/batch', { key: 'toplu-1', items: [{ ...base, title: 'C' }] })
    expect(again.body).toEqual({ replay: true, ids: ok.body.ids })
    expect((await items()).length).toBe(before + 2)
    expect((await items()).map((i) => i.no).filter((n) => n != null).sort((x, y) => x! - y!)).toEqual([1, 2, 3, 4])
    expect((await json(admin, 'POST', '/items/batch', { items: [] })).body).toMatchObject({ error: 'invalid_items' })
  }, 30_000)

  it('göç: sayaçtan önce açılmış işler oluşma sırasıyla numara alır; ikinci koşu atlar; agent çalıştıramaz', async () => {
    const fb = fbSource(org.id)
    const old = [streamIds.workItem(), streamIds.workItem()]
    for (const [i, id] of old.entries()) await fb.catalog(WorkItem).emit(id, 0, 'WorkItemCreated', {
      title: `Eski ${i}`, unit: 'platform', period: `${fy}/Q4`, fiscalYear: fy, dueAt: null, type: 'milestone', goal: null, description: '', evidence: '', pri: 1, project: null, labels: [],
    }, { actor: 'user:admin' })
    expect((await item(old[0]!)).no).toBeNull()
    expect((await json(a1, 'POST', '/items/renumber', {})).status).toBe(403)
    const r = await json(admin, 'POST', '/items/renumber', {})
    expect(r.body).toMatchObject({ numbered: 2, items: [{ id: old[0] }, { id: old[1] }] })
    const [n0, n1] = (r.body.items as Array<{ no: number }>).map((x) => x.no)
    expect(n1).toBe(n0! + 1)
    expect((await item(old[1]!)).no).toBe(n1)
    expect((await item(old[1]!)).journal.map((j) => j.what)).toContain(`got number #${n1}`)
    expect((await json(a1, 'POST', `/items/%23${n0}/comment`, { text: 'numaradan' })).status).toBe(201)
    expect((await json(admin, 'POST', '/items/renumber', {})).body).toMatchObject({ numbered: 0 })
  }, 30_000)

  it('bağlar: blocks claimable\'ı engeller, relates engellemez; kendine bağ 400, tekrar 409; kaldırma', async () => {
    const x = (await json(admin, 'POST', '/items', { ...base, title: 'Önce' })).body.id as string
    const y = (await json(admin, 'POST', '/items', { ...base, title: 'Sonra' })).body.id as string
    expect((await json(admin, 'POST', `/items/${x}/links`, { to: x, kind: 'blocks' })).body).toMatchObject({ error: 'self_link' })
    expect((await json(admin, 'POST', `/items/${x}/links`, { to: y, kind: 'ne' })).body).toMatchObject({ error: 'invalid_kind' })
    const l = await json(admin, 'POST', `/items/${x}/links`, { to: `#${(await item(y)).no}`, kind: 'blocks' })
    expect(l.status).toBe(201)
    expect(l.body).toMatchObject({ id: expect.stringMatching(/^lnk-/), from: x, to: y, kind: 'blocks' })
    expect((await json(admin, 'POST', `/items/${x}/links`, { to: y, kind: 'blocks' })).body).toMatchObject({ error: 'exists' })
    expect((await item(y)).links).toEqual([{ id: l.body.id, kind: 'blocks', item: x, dir: 'in' }])
    expect((await item(x)).links).toEqual([{ id: l.body.id, kind: 'blocks', item: y, dir: 'out' }])
    expect((await json(admin, 'DELETE', `/links/${l.body.id}`)).body).toEqual({ id: l.body.id, removed: true })
    expect((await json(admin, 'DELETE', `/links/${l.body.id}`)).status).toBe(404)
    expect((await item(y)).links).toEqual([])
  }, 30_000)
})
