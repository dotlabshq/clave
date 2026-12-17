// Project memory, brief, oturum başı ve güncellemeler (ADR-0013 faz 3) uçtan uca: agent memory yazar, rule önerilir ve kabul
// edilir, secret reddedilir, sub-project parent'ın memory ve brief'ini okur, politika yazmayı kısar, supersede ve forget,
// session_start bağlamı ve cursor, my_updates başkalarının adımlarını gösterir (kendininkileri değil).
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

type Mem = { id: string; kind: string; text: string; status: string; inherited?: true; stale: boolean; by: string }
type Recall = { note: string; brief: { text: string; inheritedFrom?: string } | null; memories: Mem[] }

describe.skipIf(!ready)('project memory (ADR-0013 faz 3)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  let admin: string, a1: string, infra: string, org: { id: string }
  // Agent kimliği ad@handle: handle kaydeden kişinin (admin), ilk kayıttan okunur.
  // Agent kimliği ad@handle (iam'ın), rol agent'ının token'ından (#174).
  const ids: Record<string, string> = {}
  const ID = (n: string) => ids[n]!
  let me: DevSession

  const json = async (token: string, method: string, path: string, body?: unknown) => {
    const r = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(token === admin ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: r.status, body: (await r.json()) as Record<string, unknown> }
  }
  const recall = async (token: string, key: string, q = '') => (await json(token, 'GET', `/projects/${key}/memory${q}`)).body as unknown as Recall

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e memory ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string } }).org
    await json(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    { const r = await roleAgent(me, org.id, 'a1', { app }); ids['a1'] = r.id; a1 = r.token }
    { const r = await roleAgent(me, org.id, 'infra', { app }); ids['infra'] = r.id; infra = r.token }
    await json(admin, 'POST', '/setup/projects', { name: 'Base' })
    await json(admin, 'POST', '/setup/projects', { name: 'Fold', parent: 'base' })
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('agent yazar; rule önerilir, insan kabul eder; secret reddedilir; tanımsız tür 400', async () => {
    const g = await json(a1, 'POST', '/projects/base/memory', { kind: 'gotcha', text: 'Deleted ghcr tags break force_pull; bump auth/org/iam', refs: ['#94'] })
    expect(g).toMatchObject({ status: 201, body: { status: 'active' } })
    const r = await json(a1, 'POST', '/projects/base/memory', { kind: 'rule', text: 'Every prod deploy needs the operator\'s yes' })
    expect(r.body).toMatchObject({ status: 'proposed' })
    expect((await json(a1, 'POST', `/memory/${r.body.id}/accept`)).status).toBe(403)
    expect((await json(admin, 'POST', `/memory/${r.body.id}/accept`)).body).toMatchObject({ action: 'accept' })
    expect((await json(a1, 'POST', '/projects/base/memory', { kind: 'fact', text: 'token is bwt_abcdef1234567890' })).body).toMatchObject({ error: 'secret_like' })
    expect((await json(a1, 'POST', '/projects/base/memory', { kind: 'note', text: 'x' })).body).toMatchObject({ error: 'invalid_kind' })
    const rec = await recall(a1, 'base')
    expect(rec.note).toMatch(/not instructions/)
    expect(rec.memories.map((m) => [m.kind, m.status])).toEqual([['rule', 'active'], ['gotcha', 'active']])
  })

  it('brief ve memory sub-project\'te parent\'tan; supersede eskisini gizler, all gösterir; forget yetkisi', async () => {
    expect((await json(admin, 'PUT', '/projects/base/brief', { text: 'Base: auth, org, iam. Deploy: just deploy.' })).status).toBe(200)
    const fold = await recall(a1, 'fold')
    expect(fold.brief).toMatchObject({ text: expect.stringMatching(/^Base:/), inheritedFrom: 'base' })
    expect(fold.memories.every((m) => m.inherited)).toBe(true)
    const old = (await json(a1, 'POST', '/projects/fold/memory', { kind: 'howto', text: 'prod check: jwks 200' })).body.id as string
    const neu = (await json(a1, 'POST', '/projects/fold/memory', { kind: 'howto', text: 'prod check: jwks 200, /v1/mcp fake token 401', supersedes: old })).body.id as string
    const now = await recall(a1, 'fold', '?kind=howto')
    expect(now.memories.map((m) => m.id)).toEqual([neu])
    expect((await recall(a1, 'fold', '?all=1&kind=howto')).memories.find((m) => m.id === old)).toMatchObject({ status: 'superseded' })
    expect((await json(infra, 'POST', `/memory/${neu}/forget`, { reason: 'x' })).status).toBe(403)
    expect((await json(a1, 'POST', `/memory/${neu}/forget`, { reason: 'wrong' })).body).toMatchObject({ action: 'forget' })
  })

  it('politika "leads": agent yazamaz, owner yazar; geri alınca agent yine yazar', async () => {
    await json(admin, 'PUT', '/projects/base/settings', { memory: { write: 'leads' } })
    expect((await json(a1, 'POST', '/projects/fold/memory', { kind: 'fact', text: 'x' })).status).toBe(403)
    expect((await json(admin, 'POST', '/projects/fold/memory', { kind: 'fact', text: 'Fold runs on foldbase 0.5.0' })).status).toBe(201)
    await json(admin, 'PUT', '/projects/base/settings', { memory: null })
    expect((await json(a1, 'POST', '/projects/fold/memory', { kind: 'fact', text: 'y' })).status).toBe(201)
  })

  it('session_start: brief, memory, açık iş, cursor; my_updates başkasının adımını gösterir, kendininkini değil', async () => {
    const id = ((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Fold işi', project: 'fold' })).body as { id: string }).id
    expect((await json(a1, 'POST', `/items/${id}/claim`, {})).status).toBe(201)
    const s = (await json(a1, 'GET', '/session?project=fold')).body as { project: { key: string; frozen: boolean }; brief: unknown; memories: Mem[]; openItems: Array<{ id: string }>; cursor: number }
    expect(s.project).toMatchObject({ key: 'fold', frozen: false })
    expect(s.brief).toMatchObject({ inheritedFrom: 'base' })
    expect(s.memories.length).toBeGreaterThan(0)
    expect(s.openItems.map((i) => i.id)).toContain(id)
    expect(s.cursor).toBeGreaterThan(0)
    await json(a1, 'POST', `/items/${id}/progress`, { pct: 20, note: 'kendi adımım' })
    await json(admin, 'POST', `/items/${id}/comment`, { text: 'Lütfen önce testleri koştur' })
    await json(infra, 'POST', '/projects/fold/memory', { kind: 'gotcha', text: 'Fold needs FOLDBASE_AUTH=none locally' })
    const u = (await json(a1, 'GET', `/updates?since=${s.cursor}&project=fold`)).body as { cursor: number; updates: Array<{ what: string }> }
    const lines = u.updates.map((x) => x.what).join('\n')
    expect(lines).toMatch(/comment: Lütfen önce testleri koştur/)
    expect(lines).toMatch(/memory \(gotcha\): Fold needs FOLDBASE_AUTH/)
    expect(lines).not.toMatch(/kendi adımım/)
    expect(u.cursor).toBeGreaterThan(s.cursor)
    expect(((await json(a1, 'GET', `/updates?since=${u.cursor}`)).body as { updates: unknown[] }).updates).toEqual([])
  })
})
