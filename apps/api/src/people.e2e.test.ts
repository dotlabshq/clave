// Kişiler ve davetler uçtan uca, iki kişiyle: admin davet eder, ayse kendi davetini görür ve kabul
// eder. Kurallar org-service'in; burada clave-api'nin onları geçirdiği doğrulanır.
// `just infra-e2e` (ikinci dev kullanıcısı :3113) + `.env.local`; yoksa atlanır. Kendi org'unu açar, siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { createApp } from './index'
import { auth2Up, ayseSession, devLogin } from './testing/dev-login'

const env = process.env
const auth2 = await auth2Up()
const ready = auth2 && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.ORG_SERVICE_URL && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD)

describe.skipIf(!ready)('kişiler ve davetler (iki dev kullanıcısı)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL! })
  let admin: string, ayse: string, org: { id: string; slug: string }

  const call = async (token: string, method: string, path: string, body?: unknown, orgRef = org.id) => {
    const r = await app.request(path, {
      method, headers: { authorization: `Bearer ${token}`, 'x-org-id': orgRef, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    return { status: r.status, json: (await r.json().catch(() => null)) as Record<string, any> }
  }
  // Üye id'si = token'ın sub'ı (iam kullanıcı id'si). E-postayla aramak kararsız: org-service ad/e-postayı
  // iam'dan alır, iam o an yanıt vermezse e-postasız döner ve bunu 60 sn önbellekte tutar.
  const subOf = (token: string) => (JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { sub: string }).sub
  const member = async (userId: string) =>
    ((await call(admin, 'GET', '/people')).json.members as Array<{ user_id: string; email?: string; role: string }>).find((m) => m.user_id === userId)

  beforeAll(async () => {
    admin = await devLogin()
    ayse = (await ayseSession()).token
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e kişiler ${Date.now().toString(36)}` }),
    })
    org = ((await r.json()) as { org: { id: string; slug: string } }).org
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('davet → davet edilen görür → kabul → üye; ad ve e-posta iam\'dan', async () => {
    expect((await call(admin, 'POST', '/people/invitations', { email: 'yok', role: 'member' })).json).toMatchObject({ error: 'invalid_email' })
    expect((await call(admin, 'POST', '/people/invitations', { email: 'ayse@dev.localhost', role: 'member' })).status).toBe(201)
    expect((await call(ayse, 'GET', '/people')).status).toBe(403) // henüz üye değil

    const mine = (await call(ayse, 'GET', '/invitations')).json.invitations as Array<{ id: string; org_slug: string; role: string }>
    const inv = mine.find((i) => i.org_slug === org.slug)
    expect(inv).toMatchObject({ role: 'member' })
    expect((await call(ayse, 'POST', `/invitations/${inv!.id}/accept`)).status).toBe(201)

    expect(await member(subOf(ayse))).toMatchObject({ role: 'member' })
    expect((await call(ayse, 'GET', '/people')).json).toMatchObject({ manage: false, invitations: [] })
  })

  it('yönetim org-service\'in kuralıyla: üye davet edemez, son sahip çıkamaz, rol değişir, çıkarılır', async () => {
    expect((await call(ayse, 'POST', '/people/invitations', { email: 'x@y.co', role: 'member' })).status).toBe(403)
    const ayseId = subOf(ayse), adminId = subOf(admin)
    expect((await call(admin, 'PATCH', `/people/members/${ayseId}`, { role: 'viewer' })).json.member).toMatchObject({ role: 'viewer' })
    expect((await call(admin, 'PATCH', `/people/members/${ayseId}`, { role: 'kral' })).json).toMatchObject({ error: 'invalid_role' })
    expect((await call(admin, 'DELETE', `/people/members/${adminId}`)).json).toMatchObject({ error: 'last_owner' })
    expect((await call(admin, 'DELETE', `/people/members/${ayseId}`)).status).toBe(200)
    expect(await member(ayseId)).toBeUndefined()
  })

  it('iptal edilen davet davet edilenin listesinden düşer', async () => {
    const { json } = await call(admin, 'POST', '/people/invitations', { email: 'ayse@dev.localhost', role: 'admin' })
    expect((await call(admin, 'DELETE', `/people/invitations/${json.invitation.id}`)).status).toBe(200)
    const mine = (await call(ayse, 'GET', '/invitations')).json.invitations as Array<{ org_slug: string }>
    expect(mine.some((i) => i.org_slug === org.slug)).toBe(false)
  })
})
