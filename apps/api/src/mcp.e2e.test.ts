// MCP uçtan uca (#174, yerel realm): @baseworks/mcp ile OAuth (401 + RFC 9728), oturumlar (MCP-Session-Id bağlantıya bağlı),
// rol agent'ları (`clave_session_start { as }`, tek çağrılık `as`), read/write erişimi ve araçların REST'i aynı kurallarla
// çağırması. Bağlantı gerçek OAuth akışıyla gelir (src/testing/agents.ts). `just realm-test`; yoksa atlanır.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { connect, type Connection } from './testing/agents'
import { devSession, type DevSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const ready = !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD && env.MCP_PUBLIC_URL && env.AUTH_URL)

type Rpc = { status: number; headers: Headers; json: { result?: any; error?: any } | null }

describe.skipIf(!ready)('MCP (OAuth, oturum, rol agent\'ı)', () => {
  const app = createApp(foldbaseFromEnv(), {
    orgServiceUrl: env.ORG_SERVICE_URL!, services,
    mcp: { resource: env.MCP_PUBLIC_URL!, issuer: env.AUTH_ISSUER!, authUrl: env.AUTH_URL!, serviceToken: services!.token },
  })
  const fy = String(new Date().getUTCFullYear())
  let me: DevSession, admin: string, org: { id: string }, conn: Connection
  let seq = 0

  const post = async (token: string | null, body: unknown, sid?: string, path = '/mcp'): Promise<Rpc> => {
    const r = await app.request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', accept: 'application/json, text/event-stream',
        ...(token ? { authorization: `Bearer ${token}` } : {}), ...(sid ? { 'mcp-session-id': sid } : {}),
      },
      body: JSON.stringify(body),
    })
    const text = await r.text()
    const data = r.headers.get('content-type')?.includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).pop() ?? '' : text
    let json: Rpc['json'] = null
    try { json = JSON.parse(data) } catch { /* boş gövde */ }
    return { status: r.status, headers: r.headers, json }
  }
  const rpc = (token: string | null, method: string, params: unknown = {}, sid?: string, path?: string) => post(token, { jsonrpc: '2.0', id: ++seq, method, params }, sid, path)
  /** initialize + initialized: oturum id'si. */
  const open = async (token: string) => {
    const init = await rpc(token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } })
    expect(init.status).toBe(200)
    const sid = init.headers.get('mcp-session-id')!
    expect(sid).toMatch(/^[A-Za-z0-9_-]{16,}$/)
    await post(token, { jsonrpc: '2.0', method: 'notifications/initialized' }, sid)
    return sid
  }
  const tool = async (token: string, sid: string, name: string, args: Record<string, unknown> = {}) => {
    const r = await rpc(token, 'tools/call', { name, arguments: args }, sid)
    const res = r.json?.result as { content: Array<{ text: string }>; isError?: boolean } | undefined
    if (!res) return { status: r.status, error: true, data: r.json?.error ?? null, headers: r.headers }
    const text = res.content[0]!.text
    let data: any = text
    try { data = JSON.parse(text) } catch { /* düz metin */ }
    return { status: r.status, error: !!res.isError, data, headers: r.headers }
  }

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    const call = (method: string, path: string, body?: unknown) => app.request(path, {
      method, headers: { authorization: `Bearer ${admin}`, ...(org ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    org = ((await (await call('POST', '/orgs', { name: `e2e mcp ${Date.now().toString(36)}` })).json()) as { org: { id: string } }).org
    await call('POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    conn = await connect(me, org.id)
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('kimliksiz 401 + WWW-Authenticate (agents scope\'u); metadata kökte; kök yol da aynı uç', async () => {
    const r = await rpc(null, 'initialize')
    expect(r.status).toBe(401)
    expect(r.headers.get('www-authenticate')).toMatch(/resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/v1\/mcp".*scope="read write agents"/)
    const m = await app.request('/.well-known/oauth-protected-resource/v1/mcp')
    expect(await m.json()).toMatchObject({ resource: env.MCP_PUBLIC_URL, authorization_servers: [env.AUTH_ISSUER], scopes_supported: ['read', 'write', 'agents'] })
    // Realm token'ı (web oturumu) MCP'ye giremez: audience bu sunucu değil.
    expect((await rpc(admin, 'initialize')).status).toBe(401)
    const init = await rpc(conn.access_token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } }, undefined, '/')
    expect(init.status).toBe(200)
    expect(init.json?.result.serverInfo).toMatchObject({ name: 'clave' })
  })

  it('araçlar clave_* adlı; as\'sız çağrı bağlantının varsayılan agent\'ı olarak çalışır', async () => {
    const sid = await open(conn.access_token)
    const names = ((await rpc(conn.access_token, 'tools/list', {}, sid)).json?.result.tools as Array<{ name: string }>).map((t) => t.name)
    expect(names.length).toBeGreaterThan(50)
    expect(names.every((n) => /^clave_[a-z_]+$/.test(n))).toBe(true)
    expect(names).toEqual(expect.arrayContaining(['clave_session_start', 'clave_claim_item', 'clave_whoami', 'clave_list_agents', 'clave_update_agent']))
    expect(names).not.toEqual(expect.arrayContaining(['clave_register_agent', 'clave_issue_agent_token']))

    const who = await tool(conn.access_token, sid, 'clave_whoami')
    expect(who.data).toMatchObject({ org: { id: org.id }, role: 'agent', actor: expect.stringMatching(/^agent:e2e@/), via_connection: expect.stringMatching(/^agent:/) })
    // Sahibin agent'ı kurulum yapar (b).
    expect((await tool(conn.access_token, sid, 'clave_add_unit', { name: 'MCP Birimi', lead: 'Ayşe K.' })).error).toBe(false)
  })

  it('clave_session_start { as }: oturumun rolü olur, sonraki araçlar o agent olarak çalışır; plan profili ve oturum günlüğü', async () => {
    const sid = await open(conn.access_token)
    const s = await tool(conn.access_token, sid, 'clave_session_start', { as: 'a1' })
    expect(s.error).toBe(false)
    expect(s.data).toMatchObject({ acting_as: expect.stringMatching(/^a1@/), role: 'agent' })
    const id = s.data.acting_as as string
    // Sonraki istek: oturumun rolü uygulanır.
    expect((await tool(conn.access_token, sid, 'clave_whoami')).data).toMatchObject({ actor: `agent:${id}`, role: 'agent', session_id: sid })
    // İş çeker, ilerler (rol agent'ı olarak, lease bu oturumda).
    const made = await tool(conn.access_token, sid, 'clave_create_item', { year: fy, q: 'Q4', unit: 'platform', title: 'MCP işi' })
    expect(made.error).toBe(false)
    const claim = await tool(conn.access_token, sid, 'clave_claim_item', { id: made.data.id })
    expect(claim).toMatchObject({ error: false, data: { id: made.data.id } })
    expect((await tool(conn.access_token, sid, 'clave_report_progress', { id: made.data.id, pct: 50, note: 'yarısı' })).error).toBe(false)
    // Panel: agent profili ve açık oturum.
    const agents = await (await app.request('/agents', { headers: { authorization: `Bearer ${admin}`, 'x-org-id': org.id } })).json() as { agents: Array<{ id: string; sessions: Array<{ id: string; live: boolean }> }> }
    expect(agents.agents.find((a) => a.id === id)?.sessions).toEqual(expect.arrayContaining([expect.objectContaining({ id: sid, live: true })]))
  })

  it('worker (ADR-0015, #254): oturumu düşen pencere anahtarıyla rolünü, project\'ini ve yerini geri alır; as\'sız oturum da worker olur', async () => {
    const sid = await open(conn.access_token)
    const s = (await tool(conn.access_token, sid, 'clave_session_start', { as: 'a1', topic: 'Harita' })).data
    expect(s).toMatchObject({ acting_as: expect.stringMatching(/^a1@/), worker: expect.stringMatching(/^wk-/), topic: 'Harita' })
    const sid2 = await open(conn.access_token)
    expect((await tool(conn.access_token, sid2, 'clave_whoami')).data.actor).toMatch(/^agent:e2e@/)   // rol kayboldu
    expect((await tool(conn.access_token, sid2, 'clave_session_start', { worker: s.worker })).data).toMatchObject({ acting_as: s.acting_as, worker: s.worker, topic: 'Harita' })
    expect((await tool(conn.access_token, sid2, 'clave_whoami')).data).toMatchObject({ actor: `agent:${s.acting_as}`, worker: s.worker, session_id: sid2 })
    expect(await tool(conn.access_token, sid2, 'clave_session_start', { worker: 'wk-yok' })).toMatchObject({ error: true })

    // Varsayılan agent: worker alır, plan profili açılmaz; anahtarıyla dönünce yine varsayılan agent.
    const d1 = await open(conn.access_token), d = (await tool(conn.access_token, d1, 'clave_session_start')).data
    expect(d).toMatchObject({ acting_as: expect.stringMatching(/^e2e@/), agent_registered: false, worker: expect.stringMatching(/^wk-/) })
    const d2 = await open(conn.access_token)
    expect((await tool(conn.access_token, d2, 'clave_session_start', { worker: d.worker })).data).toMatchObject({ acting_as: d.acting_as, worker: d.worker })
    const agents = await (await app.request('/agents', { headers: { authorization: `Bearer ${admin}`, 'x-org-id': org.id } })).json() as { agents: Array<{ id: string }> }
    expect(agents.agents.map((a) => a.id)).not.toContain(d.acting_as)
  })

  it('tek çağrılık as: rol seçmemiş oturumda alt agent kendini söyler; ikinci pencere ayrı oturum', async () => {
    const sid = await open(conn.access_token)
    const made = await tool(conn.access_token, sid, 'clave_create_item', { year: fy, q: 'Q4', unit: 'platform', title: 'Alt agent işi' })
    const claim = await tool(conn.access_token, sid, 'clave_claim_item', { id: made.data.id, as: 'a2' })
    expect(claim.error).toBe(false)
    const comment = await tool(conn.access_token, sid, 'clave_comment_item', { id: made.data.id, text: 'a2 yazdı', as: 'a2' })
    expect(comment.error).toBe(false)
    // Oturumun kendisi hâlâ varsayılan agent.
    expect((await tool(conn.access_token, sid, 'clave_whoami')).data).toMatchObject({ actor: expect.stringMatching(/^agent:e2e@/) })
    // Başka pencere: kendi oturumu; ilk oturumun id'si yalnız bu bağlantıda geçer.
    const sid2 = await open(conn.access_token)
    expect(sid2).not.toBe(sid)
  })

  it('oturum: id\'siz istek 400, bilinmeyen id 404, başka bağlantının id\'si 404; DELETE kapatır → 404', async () => {
    const sid = await open(conn.access_token)
    expect((await rpc(conn.access_token, 'tools/list')).status).toBe(400)
    expect((await rpc(conn.access_token, 'tools/list', {}, 'yok-boyle-bir-oturum-id')).status).toBe(404)
    const other = await connect(me, org.id)
    expect((await rpc(other.access_token, 'tools/list', {}, sid)).status).toBe(404)
    expect((await rpc(conn.access_token, 'tools/list', {}, sid)).status).toBe(200)
    const del = await app.request('/mcp', { method: 'DELETE', headers: { authorization: `Bearer ${conn.access_token}`, 'mcp-session-id': sid } })
    expect(del.status).toBe(204)
    expect((await rpc(conn.access_token, 'tools/list', {}, sid)).status).toBe(404)
  })

  it('#276: SSE akışı için GET hemen 405 döner (asılı kalmaz), Allow ve no-store ile; oturumlu da oturumsuz da', async () => {
    const sid = await open(conn.access_token)
    for (const extra of [{}, { 'mcp-session-id': sid }] as Array<Record<string, string>>) {
      const t0 = Date.now()
      const r = await app.request('/mcp', { method: 'GET', headers: { authorization: `Bearer ${conn.access_token}`, accept: 'text/event-stream', ...extra } })
      expect(r.status).toBe(405)
      expect(r.headers.get('allow')).toContain('POST')
      expect(r.headers.get('cache-control')).toContain('no-store')
      expect(Date.now() - t0).toBeLessThan(2000)
    }
  })

  it('read erişimli bağlantı yazma aracını göremez ve çağıramaz (403 insufficient_scope)', async () => {
    const ro = await connect(me, org.id, { access: 'read' })
    const sid = await open(ro.access_token)
    const names = ((await rpc(ro.access_token, 'tools/list', {}, sid)).json?.result.tools as Array<{ name: string }>).map((t) => t.name)
    expect(names).toContain('clave_whoami')
    expect(names).not.toContain('clave_create_item')
    const r = await rpc(ro.access_token, 'tools/call', { name: 'clave_create_item', arguments: { year: fy, q: 'Q4', unit: 'platform', title: 'x' } }, sid)
    expect(r.status).toBe(403)
    expect(r.headers.get('www-authenticate')).toMatch(/insufficient_scope/)
  })

  it('onay isteği kişiye tıklanacak bağlantı verir (karar panelde)', async () => {
    const sid = await open(conn.access_token)
    const made = await tool(conn.access_token, sid, 'clave_create_item', { year: fy, q: 'Q4', unit: 'platform', title: 'Onaylı iş' })
    expect((await tool(conn.access_token, sid, 'clave_claim_item', { id: made.data.id })).error).toBe(false)
    const r = await tool(conn.access_token, sid, 'clave_request_approval', { id: made.data.id, why: 'Prod ayarı', action: 'prod_config' })
    expect(r.data).toMatchObject({ opened: true, link: `${new URL(env.MCP_PUBLIC_URL!).origin}/app?item=${encodeURIComponent(r.data.id)}&view=inbox` })
    expect((await tool(conn.access_token, sid, 'clave_decide', { id: r.data.id, decision: 'ok' })).error).toBe(true)
  })

  it('REST\'in kuralları geçerli: olmayan birim aracın hatası olur, kodu ve durumu aynen', async () => {
    const sid = await open(conn.access_token)
    const r = await tool(conn.access_token, sid, 'clave_create_item', { year: fy, q: 'Q4', unit: 'yok', title: 'Hatalı' })
    expect(r.error).toBe(true)
    expect(r.data).toMatchObject({ status: 400 })
  })
})
