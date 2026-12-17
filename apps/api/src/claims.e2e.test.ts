// Claim, lease ve review uçtan uca (ADR-0007, ROADMAP M2 kabulü): iki agent aynı işi claim eder → biri 409;
// heartbeat kesilince lease düşer, iş active'e döner; bitti → review → geri ya da kabul; failed → insana döner.
// `just realm-test` (yerel realm); yoksa atlanır. Kendi org'unu açar ve siler. Agent'lar kişinin rol agent'ları (#174).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { NOTE_MAX } from '@clave/schema'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { roleAgent } from './testing/agents'
import { devSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const ready = !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD)

type PlanItem = { id: string; owner: string; status: string; agent?: { state: string; progress: number; log: string[] }; journal: Array<{ who: string; what: string }> }

describe.skipIf(!ready)('claim, lease, review (iki agent)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  let admin: string, a1: string, a2: string, org: { id: string }
  // Agent kimliği ad@handle (iam'ın): rol agent'ının token'ından okunur.
  const ids: Record<string, string> = {}
  const ID = (n: string) => ids[n]!

  const as = (token: string, method: string, path: string, body?: unknown) => app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(token === admin ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const post = async (token: string, path: string, body: unknown = {}) => {
    const r = await as(token, 'POST', path, body)
    return { status: r.status, body: (await r.json()) as Record<string, unknown> }
  }
  const newItem = async (extra: Record<string, unknown> = {}) =>
    ((await (await as(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'İş', ...extra })).json()) as { id: string }).id
  const item = async (id: string) =>
    ((await (await as(admin, 'GET', '/plan.json')).json()) as { items: PlanItem[] }).items.find((i) => i.id === id)!

  beforeAll(async () => {
    const me = await devSession()
    admin = me.token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e claim ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string } }).org
    await as(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    const [r1, r2] = [await roleAgent(me, org.id, 'a1', { app }), await roleAgent(me, org.id, 'a2', { app })]
    ids.a1 = r1.id; ids.a2 = r2.id; a1 = r1.token; a2 = r2.token
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('sahipsiz işi agent çeker: sahibi olur, iş devam; başkası ve insan alamaz; başkasına atanmış iş alınamaz', async () => {
    const id = await newItem()
    const c = await post(a1, `/items/${id}/claim`)
    expect(c.status).toBe(201)
    expect(c.body).toMatchObject({ id, runId: expect.stringMatching(/^run-/) })
    expect(await item(id)).toMatchObject({ owner: ID('a1'), status: 'active', agent: { state: 'claimed' } })
    expect(await post(a2, `/items/${id}/claim`)).toMatchObject({ status: 409, body: { error: 'owned' } })
    expect(await post(a1, `/items/${id}/claim`)).toMatchObject({ status: 409, body: { error: 'claimed' } })
    expect((await post(admin, `/items/${id}/claim`)).status).toBe(403)
    const human = await newItem({ owner: 'Ayşe K.' })
    expect(await post(a1, `/items/${human}/claim`)).toMatchObject({ status: 409, body: { error: 'owned' } })
  })

  it('claim yarışı: iki agent aynı anda → biri 201, öbürü 409', async () => {
    const id = await newItem()
    const [x, y] = await Promise.all([post(a1, `/items/${id}/claim`), post(a2, `/items/${id}/claim`)])
    expect([x.status, y.status].sort()).toEqual([201, 409])
    const winner = x.status === 201 ? ID('a1') : ID('a2')
    expect((await item(id)).owner).toBe(winner)
  })

  it('heartbeat: ilerleme ve not run günlüğüne; yalnız işi tutan agent', async () => {
    const id = await newItem()
    await post(a1, `/items/${id}/claim`)
    expect(await post(a1, `/items/${id}/progress`, { pct: 40, note: 'Şema okundu' })).toMatchObject({ status: 200, body: { pct: 40 } })
    expect(await post(a2, `/items/${id}/progress`, { pct: 50 })).toMatchObject({ status: 409, body: { error: 'not_holder' } })
    expect(await post(a1, `/items/${id}/progress`, { pct: 140 })).toMatchObject({ status: 400 })
    // Not sınırı NOTE_MAX (#66): 1000 geçer, 1001 400.
    expect(await post(a1, `/items/${id}/progress`, { pct: 40, note: 'n'.repeat(NOTE_MAX + 1) })).toMatchObject({ status: 400, body: { error: 'invalid_note' } })
    expect(await post(a1, `/items/${id}/progress`, { pct: 40, note: 'n'.repeat(NOTE_MAX) })).toMatchObject({ status: 200 })
    expect((await item(id)).agent).toMatchObject({ state: 'running', progress: 40, log: ['Şema okundu', 'n'.repeat(NOTE_MAX)] })
  })

  it('heartbeat kesilince lease düşer: iş active kalır, claim boşalır; aynı agent\'ın sonraki adımı sessizce yeniden alır (#64)', async () => {
    const id = await newItem()
    await post(a1, `/items/${id}/claim`, { lease_sec: 1 })
    await new Promise((r) => setTimeout(r, 1_300))
    const it1 = await item(id) // okuma süresi dolan lease'i düşürür
    expect(it1).toMatchObject({ owner: ID('a1'), status: 'active' })
    expect(it1.agent).toBeUndefined()
    expect(it1.journal.at(-1)).toEqual(expect.objectContaining({ who: 'system:lease', what: 'lease expired' }))
    expect(await post(a2, `/items/${id}/progress`, { pct: 10 })).toMatchObject({ status: 409, body: { error: 'not_holder' } })   // başkası: eskisi gibi
    const p = await post(a1, `/items/${id}/progress`, { pct: 10, note: 'sürüyor', via: 'claude-code' })
    expect(p).toMatchObject({ status: 200, body: { pct: 10 } })
    expect(Number(p.body.leaseUntil)).toBeGreaterThan(Date.now())
    const it2 = await item(id)
    expect(it2.agent).toMatchObject({ state: 'running', progress: 10, log: ['sürüyor'] })
    expect(it2.journal.slice(-2).map((j) => j.what)).toEqual([expect.stringMatching(/^lease had expired, claimed again, run-/), 'progress 10%: sürüyor'])
    expect(it2.journal.at(-2)).toMatchObject({ who: ID('a1'), via: 'claude-code' })
    expect(await post(a1, `/items/${id}/claim`)).toMatchObject({ status: 409, body: { error: 'claimed' } })

    // Dolmuş ama henüz düşmemiş lease: finish önce düşürür, sonra yeniden alır ve review'a gider.
    const id2 = await newItem()
    await post(a1, `/items/${id2}/claim`, { lease_sec: 1 })
    await new Promise((r) => setTimeout(r, 1_300))
    expect(await post(a1, `/items/${id2}/finish`, { result: 'done' })).toMatchObject({ status: 200, body: { state: 'review' } })
    expect((await item(id2)).journal.map((j) => j.what)).toEqual(expect.arrayContaining(['lease expired', expect.stringMatching(/^lease had expired, claimed again/), 'asked for review: Ayşe K.']))
  }, 15_000)   // iki gerçek lease süresi + plan okumaları; tüm paket paralel koşarken 5 sn sınırına yaklaşıyordu

  it('bitti → review (lider); geri → claim düşer, agent yeniden alır; kabul → bitti; agent review veremez', async () => {
    const id = await newItem()
    await post(a1, `/items/${id}/claim`)
    expect(await post(a1, `/items/${id}/finish`, { result: 'done', evidence: 'pr#1' })).toMatchObject({ status: 200, body: { state: 'review', reviewer: 'Ayşe K.' } })
    expect(await post(a1, `/items/${id}/claim`)).toMatchObject({ status: 409, body: { error: 'busy' } })
    expect((await post(a1, `/items/${id}/review`, { result: 'accept' })).status).toBe(403)
    expect(await post(admin, `/items/${id}/review`, { result: 'back' })).toMatchObject({ status: 400, body: { error: 'invalid_note' } })
    expect(await post(admin, `/items/${id}/review`, { result: 'back', note: 'Test eksik' })).toMatchObject({ status: 200, body: { owner: ID('a1') } })
    expect((await item(id)).agent).toBeUndefined()

    await post(a1, `/items/${id}/claim`)
    await post(a1, `/items/${id}/finish`, { result: 'done' })
    expect(await post(admin, `/items/${id}/review`, { result: 'accept' })).toMatchObject({ status: 200, body: { status: 'done' } })
    expect(await item(id)).toMatchObject({ status: 'done', agent: { state: 'done' } })
    expect(await post(a1, `/items/${id}/claim`)).toMatchObject({ status: 409, body: { error: 'closed' } })
  })

  it('failed → iş insana (lider) döner, planlandı', async () => {
    const id = await newItem()
    await post(a2, `/items/${id}/claim`)
    expect(await post(a2, `/items/${id}/finish`, { result: 'failed', note: 'Erişim yok' })).toMatchObject({ status: 200, body: { owner: 'Ayşe K.' } })
    expect(await item(id)).toMatchObject({ owner: 'Ayşe K.', status: 'planned', agent: { state: 'failed' } })
  })
})
