// Plan kurulumu uçtan uca: yeni org (POST /orgs) → varsayılan takvim → birim, iş kolu, hedef → /plan.json.
// `just infra` + `.env.local`; biri yoksa atlanır. Her koşu kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Hono } from 'hono'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { createApp } from './index'
import { Invalid, setupRoutes } from './setup'
import { devLogin } from './testing/dev-login'

const env = process.env
const ready = !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.ORG_SERVICE_URL && env.AUTH_ORIGIN &&
  env.AUTH_DEV_PASSWORD && env.AUTH_JWKS_URI)

describe.skipIf(!ready)('plan kurulumu (gerçek auth + org-service + foldbase)', () => {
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
  const setup = async () => (await (await call('GET', '/setup')).json()) as {
    years: Array<{ fy: string; periods: Array<{ key: string }> }>
    units: Array<{ key: string; name: string; lead: string; members: string[] }>
    lines: Array<{ key: string; name: string; sub: string; order: number }>
    projects: Array<{ key: string; name: string; sub: string; line: string | null; repo: string | null }>
    goals: Array<{ key: string; fy: string; line: string; title: string; unit: string; description: string; target: string }>
  }

  beforeAll(async () => {
    token = await devLogin()
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e kurulum ${Date.now().toString(36)}` }),
    })
    org = ((await r.json()) as { org: { id: string; slug: string } }).org
  }, 30_000)

  afterAll(async () => {
    if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token }).deleteOrg(org.id)
  })

  it('yeni org bu yılın varsayılan takvimiyle başlar; plan boş ama yıl var', async () => {
    const s = await setup()
    expect(s.years).toEqual([{ fy, periods: expect.arrayContaining([expect.objectContaining({ key: 'Q1' })]) }])
    expect(s.years[0]!.periods.map((p) => p.key)).toEqual(['Q1', 'Q2', 'Q3', 'Q4'])
    const plan = (await (await call('GET', '/plan.json')).json()) as { years: Record<string, unknown>; lines: unknown[] }
    expect(Object.keys(plan.years)).toEqual([fy])
    expect(plan.lines).toEqual([])
  })

  it('yıl eklenir; aynı yıl ikinci kez 409', async () => {
    const next = String(Number(fy) + 1)
    expect((await call('POST', '/setup/years', { fy: next })).status).toBe(201)
    const again = await call('POST', '/setup/years', { fy: next })
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ error: 'exists' })
    expect((await call('POST', '/setup/years', { fy: '99' })).status).toBe(400)
  })

  it('birim: Türkçe ad ASCII anahtar alır, lider ekibe girer; düzenleme anahtarı korur', async () => {
    const r = await call('POST', '/setup/units', { name: 'Ürün Geliştirme', lead: 'Ayşe K.', members: 'Can D., Ece T.' })
    expect(r.status).toBe(201)
    expect(await r.json()).toEqual({ key: 'urun-gelistirme' })
    const dup = (await (await call('POST', '/setup/units', { name: 'Ürün geliştirme' })).json()) as { key: string }
    expect(dup.key).toBe('urun-gelistirme-2')
    expect((await call('PUT', '/setup/units/urun-gelistirme', { name: 'Ürün', lead: 'Can D.', members: ['Can D.'] })).status).toBe(200)
    expect((await call('PUT', '/setup/units/yok', { name: 'Yok' })).status).toBe(404)
    expect((await call('POST', '/setup/units', { name: 'x' })).status).toBe(400)
    const u = (await setup()).units.find((x) => x.key === 'urun-gelistirme')
    expect(u).toEqual({ key: 'urun-gelistirme', name: 'Ürün', lead: 'Can D.', members: ['Can D.'], archived: false })
  })

  it('iş kolu: sıra eklenme sırası, düzenleme sırayı korur', async () => {
    await call('POST', '/setup/lines', { name: 'Altyapı', sub: 'sunucu, ağ' })
    await call('POST', '/setup/lines', { name: 'Satış' })
    expect((await call('PUT', '/setup/lines/altyapi', { name: 'Altyapı & Ağ', sub: '' })).status).toBe(200)
    expect((await setup()).lines).toEqual([
      { key: 'altyapi', name: 'Altyapı & Ağ', sub: '', order: 0, archived: false },
      { key: 'satis', name: 'Satış', sub: '', order: 1, archived: false },
    ])
  })

  it('proje: iş kolu tanımlı olmalı (isteğe bağlı); düzenleme anahtarı korur; plana düşer', async () => {
    expect(await (await call('POST', '/setup/projects', { name: 'emailfs', line: 'yok' })).json()).toMatchObject({ error: 'invalid_line' })
    expect(await (await call('POST', '/setup/projects', { name: 'emailfs', line: 'satis', repo: 'projects/emailfs' })).json()).toEqual({ key: 'emailfs' })
    expect(await (await call('POST', '/setup/projects', { name: 'Ar-Ge' })).json()).toEqual({ key: 'ar-ge' })
    expect((await call('PUT', '/setup/projects/emailfs', { name: 'emailfs', sub: 'posta', line: 'altyapi' })).status).toBe(200)
    expect((await call('PUT', '/setup/projects/yok', { name: 'Yok' })).status).toBe(404)
    expect((await setup()).projects).toEqual([
      { key: 'ar-ge', name: 'Ar-Ge', sub: '', line: null, repo: null, parent: null, archived: false },
      { key: 'emailfs', name: 'emailfs', sub: 'posta', line: 'altyapi', repo: null, parent: null, archived: false },
    ])
    const plan = (await (await call('GET', '/plan.json')).json()) as { projects: unknown[] }
    expect(plan.projects).toEqual([
      { id: 'ar-ge', name: 'Ar-Ge', sub: '', line: null, repo: null },
      { id: 'emailfs', name: 'emailfs', sub: 'posta', line: 'altyapi', repo: null },
    ])
  })

  it('hedef: yıl ve iş kolu tanımlı olmalı; düzenlenebilir ve plana düşer', async () => {
    expect(await (await call('POST', '/setup/goals', { fy, line: 'yok', title: 'Bir hedef' })).json()).toMatchObject({ error: 'invalid_line' })
    expect(await (await call('POST', '/setup/goals', { fy: '1999', line: 'satis', title: 'Bir hedef' })).json()).toMatchObject({ error: 'invalid_fy' })
    const r = await call('POST', '/setup/goals', { fy, line: 'satis', title: 'Yıllık gelir %20 artsın' })
    expect(r.status).toBe(201)
    const { key } = (await r.json()) as { key: string }
    expect(key).toBe('yillik-gelir-20-artsin')
    expect((await call('PUT', `/setup/goals/${fy}/${key}`, { line: 'altyapi', title: 'Gelir %25' })).status).toBe(200)
    // Alanları olmayan (eski biçim) hedef: boş unit/description/target (ADR-0014).
    expect((await setup()).goals).toEqual([{ key, fy, line: 'altyapi', title: 'Gelir %25', unit: '', description: '', target: '', measure: null, archived: false }])
    // Sahip birim, açıklama ve ölçü: geçersiz birim reddedilir; düzenlemede gönderilmeyen alan korunur, "" temizler.
    expect(await (await call('PUT', `/setup/goals/${fy}/${key}`, { line: 'altyapi', title: 'Gelir %25', unit: 'yok' })).json()).toMatchObject({ error: 'invalid_unit' })
    expect((await call('PUT', `/setup/goals/${fy}/${key}`, { line: 'altyapi', title: 'Gelir %25', unit: 'urun-gelistirme', description: 'Yeni müşteriler', target: '30 ödeyen org' })).status).toBe(200)
    expect((await call('PUT', `/setup/goals/${fy}/${key}`, { line: 'altyapi', title: 'Gelir %25', description: '' })).status).toBe(200)
    expect((await setup()).goals).toEqual([{ key, fy, line: 'altyapi', title: 'Gelir %25', unit: 'urun-gelistirme', description: '', target: '30 ödeyen org', measure: null, archived: false }])
    const made = await call('POST', '/setup/goals', { fy, line: 'satis', title: 'Destek hızı', unit: 'urun-gelistirme', target: '< 4 saat' })
    expect(made.status).toBe(201)
    expect(await (await call('POST', '/setup/goals', { fy, line: 'satis', title: 'Başka', unit: 'yok' })).json()).toMatchObject({ error: 'invalid_unit' })

    const plan = (await (await call('GET', '/plan.json')).json()) as {
      lines: Array<{ id: string }>; units: Record<string, { name: string }>; years: Record<string, { goals: Array<Record<string, unknown>> }>
    }
    expect(plan.lines.map((l) => l.id)).toEqual(['altyapi', 'satis'])
    expect(plan.units['urun-gelistirme']?.name).toBe('Ürün')
    const pg = plan.years[fy]?.goals ?? []
    expect(pg.find((g) => g.id === key)).toMatchObject({ id: key, line: 'altyapi', unit: 'urun-gelistirme', target: '30 ödeyen org' })
    expect(pg.find((g) => g.id === key)).not.toHaveProperty('desc')
    expect(pg.find((g) => g.id === 'destek-hizi')).toMatchObject({ unit: 'urun-gelistirme', target: '< 4 saat' })
  })
})

// Rol kapısı: orgScoped'un koyduğu rolü taklit eden bir ön katman; foldbase'e hiç gidilmez.
describe('kurulum yalnız owner/admin', () => {
  const app = (role: string) => {
    const a = new Hono()
    a.use('*', async (c, next) => { c.set('orgId', 'org-x'); c.set('orgRole', role as never); c.set('who', { kind: 'user', userId: 'u', via: 'session' }); return next() })
    a.route('/setup', setupRoutes(() => { throw new Error('foldbase çağrılmamalı') }))
    a.onError((err, c) => (err instanceof Invalid ? c.json({ error: err.code }, err.status) : c.json({ error: 'internal' }, 500)))
    return a
  }
  for (const role of ['member', 'viewer', 'service']) {
    it(`${role}: 403`, async () => {
      for (const [method, path] of [['GET', '/setup'], ['POST', '/setup/units'], ['PUT', '/setup/goals/2026/x']] as const) {
        const r = await app(role).request(path, { method })
        expect(r.status).toBe(403)
      }
    })
  }
})
