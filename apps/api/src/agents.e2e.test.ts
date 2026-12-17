// Agent'lar uçtan uca (#174, yerel realm: auth 2.7 + org 0.17 + iam 0.11 + foldbase): kişinin rol agent'ı gerçek OAuth
// akışı ve exchange ile gelir (src/testing/agents.ts). İlk `session_start` plandaki profili yazar; org'daki durumu
// (agent_policy, onay, askı) org-service'in; aynı agent olarak iki pencere birbirinin lease'ini yenilemez; kişisel
// token kişinin rolüyle çalışır. `just realm-test`; yoksa atlanır. Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resetAuthExchange } from '@baseworks/auth/hono'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { sessionStore } from './mcp'
import { connect, exchange, roleAgent } from './testing/agents'
import { auth2Up, ayseSession, devSession, type DevSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const ready = !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD && env.MCP_PUBLIC_URL)
const auth2 = ready && (await auth2Up())

type Res = { status: number; json: Record<string, any> }
const claims = (t: string) => JSON.parse(Buffer.from(t.split('.')[1]!, 'base64url').toString()) as Record<string, any>

describe.skipIf(!ready)('agent\'lar (rol agent\'ları, #174)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  let me: DevSession, admin: string, org: { id: string; slug: string }

  const call = async (token: string, method: string, path: string, body?: unknown, orgRef: string | null = org.id): Promise<Res> => {
    const r = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(orgRef ? { 'x-org-id': orgRef } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, any> }
  }

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e agent ${Date.now().toString(36)}` }),
    })
    org = ((await r.json()) as { org: { id: string; slug: string } }).org
    await call(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('rol agent\'ı: realm token\'ı rol agent\'ı, bağlantıyı (act) ve oturumu (sid) taşır; ilk session_start profili yazar', async () => {
    const a = await roleAgent(me, org.id, 'a1')
    const c = claims(a.token)
    expect(c.actor).toBe(`agent:${a.id}`)
    expect(c.act).toMatchObject({ actor: expect.stringMatching(/^agent:/) })
    expect(c.sid).toBe(a.session)
    expect(a.id).toMatch(/^a1@[a-z][a-z0-9-]*$/)

    // Profil yok → plan agent'ı bilmez; session_start yazar (ikincisi yazmaz).
    expect((await call(admin, 'GET', '/agents')).json.agents.map((x: { id: string }) => x.id)).not.toContain(a.id)
    expect((await call(a.token, 'POST', '/sessions/start', { project: null, client: 'e2e' }, null)).json).toEqual({ agent: a.id, registered: true })
    expect((await call(a.token, 'POST', '/sessions/start', {}, null)).json).toEqual({ agent: a.id, registered: false })
    const listed = (await call(admin, 'GET', '/agents')).json
    expect(listed).toMatchObject({ manage: true })
    const row = listed.agents.find((x: { id: string }) => x.id === a.id)
    expect(row).toMatchObject({ owner: expect.stringMatching(/^user:/), kind: 'unit', unit: '' })
    expect(row.sessions).toEqual([expect.objectContaining({ id: a.session, agent: a.id, client: 'e2e', credential: expect.any(String) })])

    // Profil: birim ve tür plan modelinin; olmayan birim 400.
    const enc = encodeURIComponent(a.id)
    expect((await call(admin, 'PATCH', `/agents/${enc}`, { unit: 'yok' })).json).toMatchObject({ error: 'invalid_unit' })
    expect((await call(admin, 'PATCH', `/agents/${enc}`, { unit: 'platform', kind: 'worker', description: 'Plan işleri' })).json).toEqual({ id: a.id, unit: 'platform', kind: 'worker', description: 'Plan işleri' })
    expect((await call(admin, 'GET', '/plan.json')).json.agents[a.id]).toMatchObject({ unit: 'platform', kind: 'worker' })
    // Agent agent'ları yönetemez.
    expect((await call(a.token, 'GET', '/agents', undefined, null)).status).toBe(403)
  })

  it('rol agent\'ı plan okur, iş açar (actor agent:a1@handle); sahibin agent\'ı kurulumu görür (b), kişiler kapalı; org token\'da sabit', async () => {
    const a = await roleAgent(me, org.id, 'a1', { app })
    expect((await call(a.token, 'GET', '/plan.json', undefined, null)).status).toBe(200)
    const created = await call(a.token, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Agent işi' }, null)
    expect(created.status).toBe(201)
    const plan = (await call(admin, 'GET', '/plan.json')).json as { items: Array<{ id: string; journal: Array<{ who: string; what: string }> }> }
    expect(plan.items.find((i) => i.id === created.json.id)?.journal[0]).toMatchObject({ who: a.id, what: 'created' })

    // Operatör kararı b (#174): sahip/yöneticinin agent'ı plan kurulumunu yapar; kişiler yine yalnız web oturumuyla.
    expect((await call(a.token, 'GET', '/setup', undefined, null)).status).toBe(200)
    expect((await call(a.token, 'POST', '/setup/units', { name: 'Agent Birimi', lead: 'Ayşe K.' }, null)).status).toBe(201)
    expect((await call(a.token, 'GET', '/people', undefined, null)).status).toBe(403)
    expect((await call(a.token, 'GET', '/plan.json', undefined, 'baska-org')).status).toBeGreaterThanOrEqual(400)

    const who = (await call(a.token, 'GET', '/whoami', undefined, null)).json
    expect(who).toMatchObject({ org: { id: org.id }, role: 'agent', actor: `agent:${a.id}`, person: expect.stringMatching(/^user:/), via_connection: expect.stringMatching(/^agent:/), session_id: a.session })
  })

  it('as\'sız çağrı bağlantının varsayılan agent\'ı (baseworks 0.12): agent olarak kaydedilir; karar ve review insanın', async () => {
    const conn = await connect(me, org.id, { defaultAgent: 'e2e' })
    const t = await exchange(me, conn)
    const c = claims(t)
    expect(c.act).toMatchObject({ actor: expect.stringMatching(/^agent:/) })
    expect(c.actor).toMatch(/^agent:e2e@/)
    const who = (await call(t, 'GET', '/whoami', undefined, null)).json
    expect(who).toMatchObject({ org: { id: org.id }, role: 'agent', actor: c.actor, person: `user:${claims(admin).sub}` })
    // Bağlantı hiçbir zaman kişi değil: iş açar, çeker; kişinin onay kararını veremez.
    const id = (await call(t, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Varsayılan agent işi' }, null)).json.id
    expect((await call(t, 'POST', `/items/${id}/claim`, {}, null)).status).toBe(201)
    const req = (await call(t, 'POST', `/items/${id}/request`, { why: 'prod', action: 'prod_config' }, null)).json
    expect(req).toMatchObject({ opened: true })
    expect((await call(t, 'POST', `/approvals/${req.id}/decide`, { decision: 'ok' }, null)).status).toBe(403)
    expect((await call(admin, 'POST', `/approvals/${req.id}/decide`, { decision: 'ok' })).status).toBe(200)
  })

  it('aynı agent olarak iki pencere: lease\'i tutan oturum açıkken öbürü yenileyemez; kapanınca devralır', async () => {
    const conn = await connect(me, org.id)
    const w1 = await roleAgent(me, org.id, 'a1', { connection: conn, app })
    const w2 = await roleAgent(me, org.id, 'a1', { connection: conn, app })
    expect(w1.id).toBe(w2.id)
    const id = (await call(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'İki pencere' })).json.id
    expect((await call(w1.token, 'POST', `/items/${id}/claim`, {}, null)).status).toBe(201)
    // w1'in MCP oturumu açık (deposunda kayıt var).
    const now = Date.now()
    await sessionStore.put({ id: w1.session, credential_id: 'c', owner: undefined, client_id: undefined, created_at: now, last_seen: now, idle_seconds: 3600, max_seconds: 86400, as: 'a1' })
    expect((await call(w2.token, 'POST', `/items/${id}/progress`, { pct: 10 }, null)).json).toMatchObject({ error: 'held_by_other_session' })
    expect((await call(w1.token, 'POST', `/items/${id}/progress`, { pct: 20 }, null)).status).toBe(200)
    // w1 kapandı: w2 devam eder, iş onun oturumuna geçer.
    await sessionStore.delete(w1.session)
    expect((await call(w2.token, 'POST', `/items/${id}/progress`, { pct: 30 }, null)).status).toBe(200)
    await sessionStore.put({ id: w1.session, credential_id: 'c', owner: undefined, client_id: undefined, created_at: now, last_seen: now, idle_seconds: 3600, max_seconds: 86400, as: 'a1' })
    await sessionStore.put({ id: w2.session, credential_id: 'c', owner: undefined, client_id: undefined, created_at: now, last_seen: now, idle_seconds: 3600, max_seconds: 86400, as: 'a1' })
    expect((await call(w1.token, 'POST', `/items/${id}/progress`, { pct: 40 }, null)).json).toMatchObject({ error: 'held_by_other_session' })
    await sessionStore.delete(w1.session); await sessionStore.delete(w2.session)
  })

  it.skipIf(!auth2)('org\'un agent politikası (org-service): üyenin yeni agent\'ı onay bekler, sahip onaylar, askı durdurur; sahibin agent\'ı hemen çalışır', async () => {
    const ayse = await ayseSession()
    expect((await call(admin, 'POST', '/people/invitations', { email: 'ayse@dev.localhost', role: 'member' })).status).toBe(201)
    const inv = ((await call(ayse.token, 'GET', '/invitations')).json.invitations as Array<{ id: string; org_slug: string }>).find((i) => i.org_slug === org.slug)!
    expect((await call(ayse.token, 'POST', `/invitations/${inv.id}/accept`)).status).toBe(201)

    const orgs = createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin })
    expect(await orgs.setAgentPolicy(org.id, 'agent')).toBe('agent')

    // Sahibin agent'ı (yönetici) onaylı başlar.
    const mine = await roleAgent(me, org.id, 'a2', { app })
    expect((await call(mine.token, 'GET', '/plan.json', undefined, null)).status).toBe(200)

    // Üyenin agent'ı bekler: neden modele gider.
    const hers = await roleAgent(ayse, org.id, 'a1')
    const pending = await call(hers.token, 'POST', '/sessions/start', {}, null)
    expect(pending).toMatchObject({ status: 403, json: { error: 'agent_pending_approval', message: expect.stringContaining(hers.id) } })
    expect((await call(hers.token, 'GET', '/whoami', undefined, null)).json).toMatchObject({ org: null, reason: 'agent_pending_approval' })
    expect(hers.id).not.toBe(mine.id)

    const agentId = String(claims(hers.token).sub)
    await orgs.approveAgent(org.id, agentId)
    await hers.refresh()
    expect((await call(hers.token, 'POST', '/sessions/start', {}, null)).json).toEqual({ agent: hers.id, registered: true })
    // Üye kendi agent'ını görür, başkasınınkini değil; başkasının profilini değiştiremez.
    expect((await call(ayse.token, 'GET', '/agents')).json.agents.map((a: { id: string }) => a.id)).toEqual([hers.id])
    expect((await call(ayse.token, 'PATCH', `/agents/${encodeURIComponent(mine.id)}`, { kind: 'worker' })).json).toMatchObject({ error: 'not_yours' })

    await orgs.suspendAgent(org.id, agentId)
    await hers.refresh()
    expect((await call(hers.token, 'GET', '/plan.json', undefined, null)).json).toMatchObject({ error: 'agent_suspended' })
    await orgs.setAgentPolicy(org.id, 'open')
  })

  it('kişisel token: kullanıcının rolüyle çalışır, org bağlamı token\'dan; yalnız web oturumu token yönetir', async () => {
    const issued = await call(admin, 'POST', '/me/tokens', { name: 'claude code' })
    expect(issued.status).toBe(201)
    const secret = issued.json.secret as string

    expect((await call(secret, 'GET', '/plan.json', undefined, null)).status).toBe(200)
    const created = await call(secret, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Kişisel token işi' }, null)
    expect(created.status).toBe(201)
    expect((await call(secret, 'GET', '/setup', undefined, null)).status).toBe(200) // sahip: kurulum açık
    expect((await call(secret, 'GET', '/me/tokens', undefined, null)).status).toBe(403)

    const mine = (await call(admin, 'GET', '/me/tokens', undefined, null)).json.tokens as Array<{ id: string; name: string }>
    const t = mine.find((x) => x.name === 'claude code')!
    expect((await call(admin, 'DELETE', `/me/tokens/${t.id}`, undefined, null)).status).toBe(200)
    // requireAuth exchange'i en çok realm token'ının ömrü kadar hatırlar; temizlenince iptal görünür.
    resetAuthExchange()
    expect((await call(secret, 'GET', '/plan.json', undefined, null)).status).toBe(401)
  })

  it('bilinmeyen bwt_ 401', async () => {
    expect((await call('bwt_yok', 'GET', '/plan.json')).status).toBe(401)
  })
})
