// Kimlik kapısı: realm'in ES256 token'ı geçer, gerisi 401. foldbase gerekmez: kapıyı geçen istek
// henüz yazılmamış /approvals'tan 501 alır, geçemeyen 401.
import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from './index'
import { startRealm, type TestRealm } from './testing/realm'

const unreachable = () => { throw new Error('bu testte foldbase\'e gidilmez') }
// org-service'e de gidilmez: kapı ondan önce karar verir (service token PDP'ye hiç sorulmaz).
const opts = { orgServiceUrl: 'http://127.0.0.1:9' }
const app = createApp(unreachable as never, opts)
let realm: TestRealm

beforeAll(async () => { realm = await startRealm() })
afterAll(() => realm.close())

const call = (token?: string) => app.request('/events', token ? { headers: { authorization: `Bearer ${token}` } } : {})

describe('requireAuth', () => {
  it('token yoksa 401', async () => {
    expect((await call()).status).toBe(401)
  })

  it('realm\'in insan token\'ı geçer', async () => {
    // Kimlik geçti, sıra org'da: /events org ister (X-Org-Id yok → 400). 401 değil.
    const r = await call(await realm.token('user-1'))
    expect(r.status).toBe(400)
    expect(await r.json()).toMatchObject({ error: 'org_required' })
  })

  it('başka anahtarla imzalanmış token 401', async () => {
    expect((await call(await realm.foreignToken('user-1'))).status).toBe(401)
  })

  it('başka issuer ya da audience 401', async () => {
    expect((await call(await realm.token('user-1', { issuer: 'http://evil.test' }))).status).toBe(401)
    expect((await call(await realm.token('user-1', { audience: 'other-service' }))).status).toBe(401)
  })

  it('süresi dolmuş token 401', async () => {
    expect((await call(await realm.token('user-1', { ttl: -60 }))).status).toBe(401)
  })

  it('HS256 ile basılmış token 401 (clave-api\'de paylaşılan secret yok)', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const h = b64({ alg: 'HS256', typ: 'JWT' })
    const p = b64({ sub: 'admin', type: 'human', iss: 'http://realm.test', aud: 'clave', exp: Math.floor(Date.now() / 1e3) + 300 })
    const forged = `${h}.${p}.${createHmac('sha256', 'tahmin').update(`${h}.${p}`).digest('base64url')}`
    expect((await call(forged)).status).toBe(401)
  })

  it('/healthz kapının dışında', async () => {
    const r = await createApp(() => ({ health: async () => ({ ok: true }) }) as never, opts).request('/healthz')
    expect(r.status).toBe(200)
  })

  it('service token\'ı plan okuyamaz (requireOrg service\'te üyelik bakmaz)', async () => {
    const r = await app.request('/plan.json', {
      headers: { authorization: `Bearer ${await realm.token('billing', { type: 'service' })}`, 'x-org-id': 'herhangi' },
    })
    expect(r.status).toBe(403)
  })

  it('token\'sız bilinmeyen yol 401: API yüzeyi girişsiz görünmez', async () => {
    expect((await app.request('/yok')).status).toBe(401)
  })
})
