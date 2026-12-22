// Agent'lar uçtan uca (#174, yerel realm: auth 2.7 + org 0.17 + iam 0.11 + foldbase): kişinin rol agent'ı gerçek OAuth
// akışı ve exchange ile gelir (src/testing/agents.ts). İlk `session_start` plandaki profili yazar; org'daki durumu
// (agent_policy, onay, askı) org-service'in; aynı agent olarak iki pencere birbirinin lease'ini yenilemez; kişisel
// token kişinin rolüyle çalışır. `just realm-test`; yoksa atlanır. Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resetAuthExchange } from '@baseworks/auth/hono'
import { createOrgClient } from '@baseworks/org'
import { parseAgentId, streamIds } from '@clave/schema'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { sessionStore } from './mcp'
import { clientName } from './workers'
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
    expect((await call(a.token, 'POST', '/sessions/start', { project: null, client: 'e2e' }, null)).json).toMatchObject({ agent: a.id, registered: true, worker: expect.stringMatching(/^wk-/) })
    expect((await call(a.token, 'POST', '/sessions/start', {}, null)).json).toMatchObject({ agent: a.id, registered: false })
    const listed = (await call(admin, 'GET', '/agents')).json
    expect(listed).toMatchObject({ manage: true })
    const row = listed.agents.find((x: { id: string }) => x.id === a.id)
    expect(row).toMatchObject({ owner: expect.stringMatching(/^user:/), kind: 'unit', unit: '' })
    expect(row.sessions).toEqual([expect.objectContaining({ id: a.session, agent: a.id, client: parseAgentId(String(c.act.actor).slice(6)).name, credential: expect.any(String) })])

    // Profil: birim ve tür plan modelinin; olmayan birim 400.
    const enc = encodeURIComponent(a.id)
    expect((await call(admin, 'PATCH', `/agents/${enc}`, { unit: 'yok' })).json).toMatchObject({ error: 'invalid_unit' })
    expect((await call(admin, 'PATCH', `/agents/${enc}`, { unit: 'platform', kind: 'worker', description: 'Plan işleri' })).json).toEqual({ id: a.id, unit: 'platform', kind: 'worker', description: 'Plan işleri', capacity: null })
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

  it('yeniden bağlanan pencere (#297): claim\'in run\'ı ile kendi işini sürdürür ve bitirir; yanlış run geçmez', async () => {
    const conn = await connect(me, org.id)
    const w1 = await roleAgent(me, org.id, 'a1', { connection: conn, app })
    const w2 = await roleAgent(me, org.id, 'a1', { connection: conn, app })
    const now = Date.now()
    const open = (id: string) => sessionStore.put({ id, credential_id: 'c', owner: undefined, client_id: undefined, created_at: now, last_seen: now, idle_seconds: 3600, max_seconds: 86400, as: 'a1' })
    await open(w1.session); await open(w2.session)
    try {
      const id = (await call(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Yeniden bağlanan pencere' })).json.id
      const run = (await call(w1.token, 'POST', `/items/${id}/claim`, {}, null)).json.runId
      const no = await call(w2.token, 'POST', `/items/${id}/finish`, { result: 'done' }, null)
      expect(no.status).toBe(409)
      expect(no.json).toMatchObject({ error: 'held_by_other_session' })
      expect(no.json.message).toContain('runId')
      expect((await call(w2.token, 'POST', `/items/${id}/finish`, { result: 'done', run: 'run-baska' }, null)).json).toMatchObject({ error: 'held_by_other_session' })
      // Doğru run: claim bu oturuma geçer; sonraki adım run istemez, eski oturum artık tutmaz.
      expect((await call(w2.token, 'POST', `/items/${id}/progress`, { pct: 50, run }, null)).status).toBe(200)
      expect((await call(w2.token, 'POST', `/items/${id}/progress`, { pct: 60 }, null)).status).toBe(200)
      expect((await call(w1.token, 'POST', `/items/${id}/progress`, { pct: 70 }, null)).json).toMatchObject({ error: 'held_by_other_session' })
      expect((await call(w1.token, 'POST', `/items/${id}/finish`, { result: 'done', run }, null)).json).toMatchObject({ state: 'review' })
    } finally { await sessionStore.delete(w1.session); await sessionStore.delete(w2.session) }
  })

  it('lease\'i dolan iş (#297): claim\'i alan oturum açık olsa da öbür pencere sürdürür', async () => {
    const conn = await connect(me, org.id)
    const w1 = await roleAgent(me, org.id, 'a1', { connection: conn, app })
    const w2 = await roleAgent(me, org.id, 'a1', { connection: conn, app })
    const now = Date.now()
    for (const id of [w1.session, w2.session]) await sessionStore.put({ id, credential_id: 'c', owner: undefined, client_id: undefined, created_at: now, last_seen: now, idle_seconds: 3600, max_seconds: 86400, as: 'a1' })
    try {
      for (const dropped of [false, true]) {
        const id = (await call(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: `Lease doldu ${dropped}` })).json.id
        expect((await call(w1.token, 'POST', `/items/${id}/claim`, { lease_sec: 1 }, null)).status).toBe(201)
        await new Promise((r) => setTimeout(r, 1200))
        if (dropped) await call(admin, 'GET', '/plan.json')   // okuma, dolan lease'i düşürür (WorkItemLeaseExpired)
        // Yeniden alınan işin run'ı yenidir; progress onu döndürür, pencere sonraki yeniden bağlanmada onu kullanır.
        const p = (await call(w2.token, 'POST', `/items/${id}/progress`, { pct: 10 }, null)).json
        expect(p.runId).toMatch(/^run-/)
        expect((await call(w1.token, 'POST', `/items/${id}/progress`, { pct: 20 }, null)).json).toMatchObject({ error: 'held_by_other_session' })
        expect((await call(w1.token, 'POST', `/items/${id}/finish`, { result: 'done', run: p.runId }, null)).json).toMatchObject({ state: 'review' })
      }
    } finally { await sessionStore.delete(w1.session); await sessionStore.delete(w2.session) }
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
    expect((await call(hers.token, 'POST', '/sessions/start', { topic: 'Ayşe\'nin konusu' }, null)).json).toMatchObject({ agent: hers.id, registered: true })
    // Üye kendi agent'ını görür, başkasınınkini değil; başkasının profilini değiştiremez.
    expect((await call(ayse.token, 'GET', '/agents')).json.agents.map((a: { id: string }) => a.id)).toEqual([hers.id])
    expect((await call(ayse.token, 'PATCH', `/agents/${encodeURIComponent(mine.id)}`, { kind: 'worker' })).json).toMatchObject({ error: 'not_yours' })

    // İstemci ve konu (ADR-0015): üye kendi penceresininkini görür, sahibin penceresininkini görmez; kişi ve worker herkese açık.
    const mineId = (await call(mine.token, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Sahibin işi' }, null)).json.id
    await call(mine.token, 'POST', `/items/${mineId}/claim`, { via: 'gizli-istemci' }, null)
    const hersId = (await call(hers.token, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Üyenin işi' }, null)).json.id
    const byOf = async (token: string, ref: string | null = org.id) => {
      const items = (await call(token, 'GET', '/plan.json', undefined, ref)).json.items as Array<{ id: string; journal: Array<{ by?: Record<string, string> }> }>
      return [mineId, hersId].map((id) => items.find((i) => i.id === id)!.journal[0]!.by!)
    }
    for (const [token, ref] of [[ayse.token, org.id], [hers.token, null]] as const) {
      const [m, h] = await byOf(token, ref)
      expect(m).toMatchObject({ person: expect.any(String), worker: expect.stringMatching(/^wk-/) })
      expect(m).not.toHaveProperty('client')
      expect(h).toHaveProperty('client')
    }
    for (const b of await byOf(admin)) expect(b).toHaveProperty('client')
    expect(JSON.stringify((await call(ayse.token, 'GET', '/plan.json')).json)).not.toContain(mine.session)
    // Agent'ın kendi yazdığı `via` da istemciyi söyler: üyeye gitmez, sahibe gider. Tutulan iş üyeye görünür.
    const hersPlan = (await call(ayse.token, 'GET', '/plan.json')).json
    expect(JSON.stringify(hersPlan)).not.toContain('gizli-istemci')
    expect(JSON.stringify((await call(admin, 'GET', '/plan.json')).json)).toContain('gizli-istemci')
    const w = (hersPlan.workers as Array<Record<string, unknown>>).find((x) => (x.items as string[]).includes(mineId))!
    expect(w).toMatchObject({ agent: mine.id, state: 'working' })
    for (const k of ['client', 'topic', 'seen', 'started', 'mine']) expect(w).not.toHaveProperty(k)
    const seen = (await call(ayse.token, 'GET', '/agents/sessions')).json.sessions as Array<{ agent: string; topic: string }>
    expect(seen.map((s) => [s.agent, s.topic])).toEqual([[hers.id, 'Ayşe\'nin konusu']])
    // Başkasının worker anahtarı yokmuş gibi.
    const key = (await call(mine.token, 'POST', '/sessions/start', {}, null)).json.worker
    expect((await call(hers.token, 'POST', '/sessions/start', { worker: key }, null))).toMatchObject({ status: 404, json: { error: 'unknown_worker' } })

    await orgs.suspendAgent(org.id, agentId)
    await hers.refresh()
    expect((await call(hers.token, 'GET', '/plan.json', undefined, null)).json).toMatchObject({ error: 'agent_suspended' })
    await orgs.setAgentPolicy(org.id, 'open')
  })

  it('kim yaptı (ADR-0015): agent olayı kişiyi, oturumu, istemciyi, worker\'ı ve project\'i taşır; insanın ve sistemin olayı taşımaz', async () => {
    const fb = foldbaseFromEnv()(org.id)
    const line = (await call(admin, 'POST', '/setup/lines', { name: 'Ürün' })).json.key
    const project = (await call(admin, 'POST', '/setup/projects', { name: 'Atlas', line })).json.key
    const w = await roleAgent(me, org.id, 'a1')
    // session_start'sız pencere: worker yok, kişi ve istemci yine var.
    const id = (await call(w.token, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Kim yaptı' }, null)).json.id
    const started = (await call(w.token, 'POST', '/sessions/start', { project, topic: 'Editör seçimi' }, null)).json
    expect(started).toMatchObject({ project, topic: 'Editör seçimi', worker: expect.stringMatching(/^wk-/) })
    expect((await call(w.token, 'POST', `/items/${id}/claim`, { lease_sec: 1, via: 'uydurma-istemci' }, null)).status).toBe(201)
    await call(admin, 'POST', `/items/${id}/comment`, { text: 'insan yorumu' })
    await new Promise((r) => setTimeout(r, 1100))
    const plan = (await call(admin, 'GET', '/plan.json')).json   // lease'i düşürür (system:lease)

    const client = parseAgentId(String(claims(w.token).act.actor).slice(6)).name, shownClient = clientName(client), person = `user:${claims(admin).sub}`
    const events = await fb.readStream(id)
    const meta = (type: string) => events.find((e) => e.type === type)!.metadata
    expect(meta('WorkItemCreated')).toEqual({ person, session: w.session, client, writtenBy: 'clave-api' })   // writtenBy foldbase'in
    expect(meta('WorkItemClaimed')).toEqual({ person, session: w.session, client, worker: started.worker, project, writtenBy: 'clave-api' })
    expect(meta('WorkItemCommented')).not.toHaveProperty('person')
    expect(meta('WorkItemLeaseExpired')).not.toHaveProperty('person')
    // Tam günlük iş ayrıntısında (ADR-0017); plan.json yalnız son satırları taşır.
    const journal = (await call(admin, 'GET', `/items/${id}`)).json.item.journal as Array<{ what: string; via?: string; by?: unknown }>
    expect(journal.find((j) => j.what.startsWith('claimed'))).toMatchObject({ via: 'uydurma-istemci', by: { worker: started.worker, project, client: shownClient, person: expect.any(String) } })
    expect(journal.find((j) => j.what.startsWith('comment'))).not.toHaveProperty('by')
    expect((await call(w.token, 'GET', '/whoami', undefined, null)).json).toMatchObject({ worker: started.worker })

    // Şu an kimde (#297): lease'i dolan iş kimsede değil (stalled); yeniden alınca pencere görünür, onay beklerken "waiting".
    const itemOf = async () => (await call(admin, 'GET', '/plan.json')).json.items.find((i: { id: string }) => i.id === id)
    expect(await itemOf()).toMatchObject({ stalled: { when: expect.any(String) } })
    await call(w.token, 'POST', `/items/${id}/progress`, { pct: 30, lease_sec: 600 }, null)
    const now = await itemOf()
    expect(now).toMatchObject({ working: { agent: w.id, by: { worker: started.worker, client: shownClient } } })
    expect(now).not.toHaveProperty('stalled')
    await call(w.token, 'POST', `/items/${id}/request`, { why: 'prod', action: 'prod_config' }, null)
    expect((await itemOf()).working).toMatchObject({ waiting: true })

    // Worker listesi: iş tutan ve boştaki pencere; boştaki yalnız oturumu açıksa.
    const now0 = Date.now(), idle = await roleAgent(me, org.id, 'a1', { app })
    await sessionStore.put({ id: idle.session, credential_id: 'c', owner: undefined, client_id: undefined, created_at: now0, last_seen: now0, idle_seconds: 3600, max_seconds: 86400, as: 'a1' })
    const workers = (await call(admin, 'GET', '/plan.json')).json.workers as Array<Record<string, unknown>>
    expect(workers.find((x) => x.id === started.worker)).toMatchObject({ state: 'waiting', items: [id], mine: true, project })
    expect(workers.filter((x) => x.state === 'idle')).toEqual([expect.objectContaining({ agent: idle.id, seen: expect.any(String) })])
    await sessionStore.delete(idle.session)
    expect(((await call(admin, 'GET', '/plan.json')).json.workers as Array<Record<string, unknown>>).filter((x) => x.state === 'idle')).toEqual([])
  })

  it('worker: yeniden bağlanan pencere aynı kalır, söylenmeyen project ve konu geri gelir; ikinci pencere ayrı; geçersiz girdi iz bırakmaz', async () => {
    const fb = foldbaseFromEnv()(org.id)
    const conn = await connect(me, org.id)
    const w1 = await roleAgent(me, org.id, 'a1', { connection: conn }), w2 = await roleAgent(me, org.id, 'a1', { connection: conn })
    const start = async (a: { token: string }, b: Record<string, unknown> = {}) => (await call(a.token, 'POST', '/sessions/start', b, null)).json
    const first = await start(w1, { project: 'atlas', topic: 'Konu' })
    expect((await start(w2, { project: 'atlas' })).worker).not.toBe(first.worker)
    const again = await roleAgent(me, org.id, 'a1', { connection: conn })
    expect(await start(again, { worker: first.worker })).toMatchObject({ worker: first.worker, project: 'atlas', topic: 'Konu' })
    // Aynı oturumda yeniden: konu değişir, project kalır; hiçbir şey değişmezse olay yazılmaz.
    expect(await start(again, { topic: 'Yeni konu' })).toMatchObject({ worker: first.worker, project: 'atlas', topic: 'Yeni konu' })
    await start(again)
    expect((await fb.readStream(streamIds.session(again.session))).map((e) => e.type)).toEqual(['SessionStarted', 'SessionUpdated'])

    const bad = await roleAgent(me, org.id, 'a1', { connection: conn })
    expect(await start(bad, { worker: 'wk-yok' })).toMatchObject({ error: 'unknown_worker' })
    expect(await start(bad, { topic: 'x'.repeat(81) })).toMatchObject({ error: 'invalid_topic' })
    expect(await start(bad, { topic: 'password: hunter2hunter2' })).toMatchObject({ error: 'secret_like' })
    expect(await start(bad, { project: 'yok' })).toMatchObject({ error: 'not_found' })
    expect((await fb.streamVersion(streamIds.session(bad.session))).version).toBe(0)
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
