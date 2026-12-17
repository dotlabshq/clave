// Uçtan uca org bağlamı: gerçek auth-service (dev login), gerçek org-service (PDP), gerçek foldbase.
// `just infra` + `.env.local` (just dev-secrets); biri yoksa atlanır. Her koşu kendi org'larını açar.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { createApp, slugify } from './index'
import { buildPlan, planForRole } from './plan'
import { seed } from './seed'
import { devLogin } from './testing/dev-login'

const env = process.env
const ready = !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.ORG_SERVICE_URL && env.AUTH_ORIGIN &&
  env.AUTH_DEV_PASSWORD && env.AUTH_JWKS_URI)
const mock = JSON.parse(readFileSync(fileURLToPath(new URL('../../../data/plan.mock.json', import.meta.url)), 'utf8'))

describe.skipIf(!ready)('org bağlamı (gerçek auth + org-service + foldbase)', () => {
  const stamp = Date.now().toString(36)
  const fb = foldbaseFromEnv()
  const app = createApp(fb, { orgServiceUrl: env.ORG_SERVICE_URL!, demo: { mock } })
  const demoOrgs: string[] = []
  let token: string
  let seeded: { id: string; slug: string }
  let empty: { id: string; slug: string }
  const get = (path: string, org?: string) =>
    app.request(path, { headers: { authorization: `Bearer ${token}`, ...(org ? { 'x-org-id': org } : {}) } })

  beforeAll(async () => {
    token = await devLogin()
    const org = createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token })
    seeded = await org.createOrg({ name: `e2e ${stamp}`, slug: `e2e-${stamp}` })
    empty = await org.createOrg({ name: `e2e boş ${stamp}`, slug: `e2e-bos-${stamp}` })
    await seed(mock, fb(seeded.id))
  }, 60_000)

  // Org'lar dev kullanıcısının seçicisinde birikmesin. (Olaylar foldbase'te kalır: yalnız eklemeli.)
  afterAll(async () => {
    const org = createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token })
    for (const id of [seeded?.id, empty?.id, ...demoOrgs]) if (id) await org.deleteOrg(id)
  })

  it('/orgs kullanıcının org\'larını ve rolünü verir', async () => {
    const { orgs } = (await (await get('/orgs')).json()) as { orgs: Array<{ id: string; slug: string; role: string }> }
    expect(orgs).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: seeded.id, slug: seeded.slug, role: 'owner' }),
      expect.objectContaining({ id: empty.id, role: 'owner' }),
    ]))
  })

  it('X-Org-Id yoksa 400', async () => {
    const r = await get('/plan.json')
    expect(r.status).toBe(400)
    expect(await r.json()).toMatchObject({ error: 'org_required' })
  })

  it('slug ile çağrı kanonik org\'un tenant\'ını okur', async () => {
    const r = await get('/plan.json', seeded.slug)
    expect(r.status).toBe(200)
    expect(((await r.json()) as { items: unknown[] }).items).toHaveLength(mock.items.length)
  })

  it('org\'lar birbirinin verisini görmez (tenant = org)', async () => {
    const r = await get('/plan.json', empty.id)
    expect(r.status).toBe(200)
    expect(((await r.json()) as { items: unknown[] }).items).toHaveLength(0)
  })

  const post = (body: unknown, a = app) =>
    a.request('/orgs', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })

  it('POST /orgs: kullanıcının verdiği adla org açar, sahibi o olur; örnek plan istenirse yüklenir', async () => {
    const r = await post({ name: `Örnek Şirket ${stamp}`, sample: true })
    expect(r.status).toBe(201)
    const { org, events } = (await r.json()) as { org: { id: string; slug: string; name: string }; events: number }
    demoOrgs.push(org.id)
    expect(org).toMatchObject({ name: `Örnek Şirket ${stamp}`, slug: `ornek-sirket-${stamp}` })
    expect(events).toBeGreaterThan(300)
    const { orgs } = (await (await get('/orgs')).json()) as { orgs: Array<{ id: string; role: string }> }
    expect(orgs).toContainEqual(expect.objectContaining({ id: org.id, role: 'owner', sample: true }))
    expect(((await (await get('/plan.json', org.slug)).json()) as { items: unknown[] }).items).toHaveLength(mock.items.length)
  }, 30_000) // örnek plan: 374 olay sırayla yazılır

  it('POST /orgs: slug alınmışsa ek alır; örneksiz org boş başlar', async () => {
    const r = await post({ name: `Örnek Şirket ${stamp}` })
    expect(r.status).toBe(201)
    const { org, events } = (await r.json()) as { org: { id: string; slug: string }; events: number }
    demoOrgs.push(org.id)
    expect(org.slug).toMatch(new RegExp(`^ornek-sirket-${stamp}-[a-z0-9]{1,4}$`))
    expect(events).toBe(0)
    const { orgs } = (await (await get('/orgs')).json()) as { orgs: Array<{ id: string; sample: boolean }> }
    expect(orgs).toContainEqual(expect.objectContaining({ id: org.id, sample: false }))
  })

  it('POST /orgs: geçersiz ad 400; DEMO_MODE kapalıyken örnek plan 400', async () => {
    expect((await post({ name: ' x ' })).status).toBe(400)
    const plain = createApp(fb, { orgServiceUrl: env.ORG_SERVICE_URL! })
    expect((await post({ name: `Örneksiz ${stamp}`, sample: true }, plain)).status).toBe(400)
  })

  it('olmayan org da 403: hangi org\'ların var olduğu sızmaz (org-service burada 404 verir)', async () => {
    for (const ref of ['01a00000-0000-7000-8000-000000000000', `yok-${stamp}`]) {
      const r = await get('/plan.json', ref)
      expect(r.status).toBe(403)
      expect(await r.json()).toEqual({ error: 'forbidden', message: 'You have no access to this org' })
    }
  })
})

describe('rol', () => {
  it('viewer yalnız L0/L1, hedefleri ve projeleri (depo yolu olmadan) görür', async () => {
    const plan = {
      people: ['a'], items: [{}], agents: { x: {} }, loops: [{}], years: { '2026': {} }, units: { u: {} },
      projects: [{ id: 'p', name: 'P', sub: '', line: null, repo: 'projects/p' }],
    }
    const v = planForRole(plan as never, 'viewer')
    expect(v).toMatchObject({ people: [], items: [], agents: {}, loops: [], years: plan.years, units: plan.units })
    expect(v.projects).toEqual([{ id: 'p', name: 'P', sub: '', line: null, repo: null }])
    expect(planForRole(plan as never, 'member')).toBe(plan)
  })

  it('buildPlan tenant\'tan bağımsız bir fonksiyon (org id dışarıdan)', () => {
    expect(buildPlan.length).toBeGreaterThanOrEqual(1)
  })
})

describe('slugify', () => {
  it('Türkçe harfleri sadeleştirir, org-service biçimine uyar', () => {
    expect(slugify('Acme Şirketi')).toBe('acme-sirketi')
    expect(slugify('  Çağrı & Gümüş Ltd. ')).toBe('cagri-gumus-ltd')
    expect(slugify('İstanbul Ofisi')).toBe('istanbul-ofisi')
    // noktasız ı: @baseworks/core generateSlug bunu siler ("is-k-yaz-l-m")
    expect(slugify('Işık Yazılım')).toBe('isik-yazilim')
    expect(slugify('Café Münih')).toBe('cafe-munih')
    expect(slugify('***')).toMatch(/^org-[a-z0-9]+$/)
    expect(slugify('a'.repeat(80))).toHaveLength(40)
  })
})
