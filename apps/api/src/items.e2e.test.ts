// İş komutları uçtan uca: yeni org → birim, hedef → iş oluştur, düzenle → /plan.json.
// `just infra` + `.env.local`; biri yoksa atlanır. Her koşu kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Hono } from 'hono'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { createApp } from './index'
import { itemRoutes } from './items'
import { Invalid } from './setup'
import { devLogin } from './testing/dev-login'

const env = process.env
const ready = !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.ORG_SERVICE_URL && env.AUTH_ORIGIN &&
  env.AUTH_DEV_PASSWORD && env.AUTH_JWKS_URI)

type PlanItem = { id: string; year: string; q: string; unit: string; title: string; owner: string; type: string; status: string; goal: string; evidence: string; desc: string; journal: Array<{ what: string }> }

describe.skipIf(!ready)('iş komutları (gerçek auth + org-service + foldbase)', () => {
  const fb = foldbaseFromEnv()
  const app = createApp(fb, { orgServiceUrl: env.ORG_SERVICE_URL! })
  const fy = String(new Date().getUTCFullYear())
  let token: string
  let org: { id: string; slug: string }

  const call = (method: string, path: string, body?: unknown) => app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, 'x-org-id': org.id, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const items = async () => ((await (await call('GET', '/plan.json')).json()) as { items: PlanItem[] }).items

  beforeAll(async () => {
    token = await devLogin()
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e işler ${Date.now().toString(36)}` }),
    })
    org = ((await r.json()) as { org: { id: string; slug: string } }).org
    await call('POST', '/setup/units', { name: 'Altyapı', lead: 'Ayşe K.', members: 'Can D.' })
    await call('POST', '/setup/lines', { name: 'Platform' })
    await call('POST', '/setup/goals', { fy, line: 'platform', title: 'Kesinti yarıya insin' })
    await call('POST', '/setup/projects', { name: 'Yedek', line: 'platform' })
  }, 30_000)

  afterAll(async () => {
    if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token }).deleteOrg(org.id)
  })

  it('yıl, dönem, birim ve hedef doğrulanır', async () => {
    const base = { year: fy, q: 'Q4', unit: 'altyapi', title: 'Bir iş' }
    expect(await (await call('POST', '/items', { ...base, year: '1999' })).json()).toMatchObject({ error: 'invalid_fy' })
    expect(await (await call('POST', '/items', { ...base, q: 'Q9' })).json()).toMatchObject({ error: 'invalid_period' })
    expect(await (await call('POST', '/items', { ...base, unit: 'yok' })).json()).toMatchObject({ error: 'invalid_unit' })
    expect(await (await call('POST', '/items', { ...base, goal: 'yok' })).json()).toMatchObject({ error: 'invalid_goal' })
    expect(await (await call('POST', '/items', { ...base, project: 'yok' })).json()).toMatchObject({ error: 'invalid_project' })
    expect(await (await call('POST', '/items', { ...base, title: '' })).json()).toMatchObject({ error: 'invalid_title' })
    expect(await (await call('POST', '/items', { ...base, status: 'belki' })).json()).toMatchObject({ error: 'invalid_status' })
    expect(await items()).toEqual([])
  })

  it('yeni iş: sahip ve durumla oluşur, plana düşer; düzenleme alanları ve durumu değiştirir', async () => {
    const r = await call('POST', '/items', {
      year: fy, q: 'Q4', unit: 'altyapi', title: 'Yedekleme otomasyonu', owner: 'Ayşe K.', status: 'devam',
      type: 'sürekli', goal: 'kesinti-yariya-insin', evidence: 'PR #12', desc: 'Gece yedekleri',
    })
    expect(r.status).toBe(201)
    const { id } = (await r.json()) as { id: string }
    expect(id).toMatch(/^wi-/)
    expect(await items()).toEqual([expect.objectContaining({
      id, year: fy, q: 'Q4', unit: 'altyapi', title: 'Yedekleme otomasyonu', owner: 'Ayşe K.', status: 'active',
      type: 'ongoing', goal: 'kesinti-yariya-insin', evidence: 'PR #12', desc: 'Gece yedekleri',
    })])

    const e = await call('PUT', `/items/${id}`, { title: 'Yedekleme', owner: 'Can D.', status: 'done', goal: '', evidence: '', desc: '' })
    expect(e.status).toBe(200)
    const [it] = await items()
    expect(it).toMatchObject({ id, title: 'Yedekleme', owner: 'Can D.', status: 'done', goal: '', q: 'Q4', type: 'ongoing' })
    const full = ((await (await call('GET', `/items/${id}`)).json()) as { item: PlanItem }).item   // tam günlük (ADR-0017)
    const line = (j: { what: string; at?: string }) => [j.what, j.at]   // `when` göreli, karşılaştırılmaz
    expect(it!.journal.map(line)).toEqual(full.journal.slice(-3).map(line))
    expect(full.journal.map((j) => j.what)).toEqual([
      'created', 'assigned to Ayşe K.', 'set status to "in progress"', 'edited', 'assigned to Can D.', 'set status to "done"',
    ])
  })

  it('proje: oluşturmada verilir, plana düşer; gövdede yoksa düzenleme korur, boş metin kaldırır', async () => {
    const id = ((await (await call('POST', '/items', { year: fy, q: 'Q4', unit: 'altyapi', title: 'Yedekleme', project: 'yedek' })).json()) as { id: string }).id
    const one = async () => (await items()).find((i) => i.id === id) as PlanItem & { project?: string }
    expect((await one()).project).toBe('yedek')
    await call('PUT', `/items/${id}`, { title: 'Yedekleme v2' })
    expect(await one()).toMatchObject({ title: 'Yedekleme v2', project: 'yedek' })
    await call('PUT', `/items/${id}`, { title: 'Yedekleme v2', project: '' })
    expect((await one()).project).toBeUndefined()
  })

  it('olmayan iş 404', async () => {
    expect((await call('PUT', '/items/wi-yok', { title: 'x' })).status).toBe(404)
    expect((await call('PUT', '/items/ap-1', { title: 'x' })).status).toBe(404)
  })
})

// Rol kapısı: orgScoped'un koyduğu rolü taklit eden bir ön katman.
describe('iş yazma: viewer ve service değil', () => {
  const app = (role: string) => {
    const a = new Hono()
    a.use('*', async (c, next) => { c.set('orgId', 'org-x'); c.set('orgRole', role as never); c.set('who', { kind: 'user', userId: 'u', via: 'session' }); return next() })
    a.route('/items', itemRoutes(() => { throw new Invalid('reached', 'kapıdan geçti', 409) }))
    a.onError((err, c) => (err instanceof Invalid ? c.json({ error: err.code }, err.status) : c.json({ error: 'internal' }, 500)))
    return a
  }
  for (const role of ['viewer', 'service']) {
    it(`${role}: 403`, async () => {
      for (const [method, path] of [['POST', '/items'], ['PUT', '/items/wi-x']] as const) {
        expect((await app(role).request(path, { method })).status).toBe(403)
      }
    })
  }
  it('member kapıdan geçer', async () => {
    expect((await app('member').request('/items', { method: 'POST' })).status).toBe(409)
  })
})
