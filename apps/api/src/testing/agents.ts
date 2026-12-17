// e2e testleri için kişinin agent'ı (#174): gerçek OAuth akışı ve exchange, Claude Code'un yaptığı gibi.
//   1. istemci kaydı (RFC 7591, bir kez), 2. onay sayfası kişinin auth oturumuyla, onay, 3. kod → erişim token'ı
//   (audience = MCP_PUBLIC_URL), 4. clave-api'nin servis kimliğiyle exchange (RFC 8693) `agent=<ad>`, `session=<id>`:
//   realm token'ı rol agent'ı (sub), bağlantı (`act`) ve oturum (`sid`) taşır. Rol agent'ı iam'da ilk kullanımda açılır.
// Kişi başına saatte 10 yeni agent sınırı var: testler aynı küçük ad kümesini kullanır (a1, a2, a3, reviewer).
import { createHash, randomBytes } from 'node:crypto'
import { serviceToken } from '@baseworks/auth/service-token'
import type { DevSession } from './dev-login'

const env = process.env
const api = (s: DevSession) => `${s.origin}/api`
const REDIRECT = 'http://127.0.0.1:48123/callback'
export const mcpResource = () => env.MCP_PUBLIC_URL ?? `${env.AUTH_ISSUER}/v1/mcp`

let client: Promise<string> | undefined
/** Testlerin OAuth istemcisi (herkese açık, PKCE): global-setup bir kez kaydeder (auth kaydı adres başına sınırlar). */
export const registerClient = (authApi: string) => fetch(`${authApi}/register`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ client_name: 'clave e2e', redirect_uris: [REDIRECT] }),
}).then(async (r) => {
  if (r.status !== 201) throw new Error(`register: HTTP ${r.status} ${await r.text()}`)
  return ((await r.json()) as { client_id: string }).client_id
})
const clientId = (s: DevSession) => (client ??= env.E2E_OAUTH_CLIENT ? Promise.resolve(env.E2E_OAUTH_CLIENT) : registerClient(api(s)))

const svc = () => serviceToken({ auth_url: env.AUTH_URL!, client_id: 'clave-api', client_secret: env.CLAVE_API_AUTH_SECRET! })
let service: ReturnType<typeof svc> | undefined

export interface Connection { access_token: string; scope: string }

/** Kişi istemciyi bir org için onaylar: erişim token'ı (bağlantı = iam'da `claude-code` benzeri agent). */
export async function connect(s: DevSession, orgId: string, o: { scope?: string; access?: 'read' | 'write'; defaultAgent?: string } = {}): Promise<Connection> {
  // Paralel test dosyaları aynı istemciyle aynı anda bağlanınca iam bağlantı agent'ını iki kez açmaya çalışır
  // (grant_agent_name_taken) ya da aynı bağlantıya aynı anda token yazar (grant_concurrency_conflict, temiz
  // bir realm'de ilk koşuda görülür): biri kazanır, öbürü kısa beklemeyle yeniden dener ve var olanı kullanır.
  for (let attempt = 0; ; attempt++) {
    try { return await connectOnce(s, orgId, o) } catch (e) {
      const m = String((e as Error).message)
      if (attempt >= 6 || !/grant_agent_name_taken|grant_concurrency_conflict/.test(m)) throw e
      await new Promise((r) => setTimeout(r, 200 + Math.random() * 400 * (attempt + 1)))
    }
  }
}

async function connectOnce(s: DevSession, orgId: string, o: { scope?: string; access?: 'read' | 'write'; defaultAgent?: string }): Promise<Connection> {
  const id = await clientId(s)
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const q = new URLSearchParams({
    response_type: 'code', client_id: id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256',
    state: randomBytes(4).toString('hex'), scope: o.scope ?? 'read write agents', resource: mcpResource(),
  })
  const page = await fetch(`${api(s)}/authorize?${q}`, { headers: { cookie: s.cookie }, redirect: 'manual' })
  const html = await page.text()
  const req = /name="req" value="([^"]+)"/.exec(html)?.[1]
  if (!req) throw new Error(`authorize: HTTP ${page.status} ${html.slice(0, 200)}`)
  const done = await fetch(`${api(s)}/authorize`, {
    method: 'POST', headers: { cookie: s.cookie, 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual',
    // baseworks 0.12: kişi bağlantının varsayılan agent'ını seçer (yoksa açılır); `as`'sız çağrı onun adına.
    body: new URLSearchParams({ req, decision: 'approve', org_id: orgId, access: o.access ?? 'write', new_agent: o.defaultAgent ?? 'e2e' }),
  })
  const code = new URL(done.headers.get('location') ?? 'x:', 'http://x').searchParams.get('code')
  if (!code) throw new Error(`approve: HTTP ${done.status} ${done.headers.get('location')}`)
  const t = await fetch(`${api(s)}/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: id, code, code_verifier: verifier, redirect_uri: REDIRECT, resource: mcpResource() }),
  })
  if (!t.ok) throw new Error(`token: HTTP ${t.status} ${await t.text()}`)
  return (await t.json()) as Connection
}

/** Bağlantının erişim token'ını realm token'ına çevirir; `agent` verilirse o rol agent'ı olarak. */
export async function exchange(s: DevSession, c: Connection, o: { agent?: string; session?: string } = {}): Promise<string> {
  const r = await fetch(`${api(s)}/token`, {
    method: 'POST', headers: { authorization: `Bearer ${await (service ??= svc())()}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange', subject_token: c.access_token,
      subject_token_type: 'urn:ietf:params:oauth:token-type:access_token', resource: mcpResource(),
      ...(o.agent ? { agent: o.agent } : {}), session: o.session ?? randomBytes(16).toString('base64url'),
    }),
  })
  const body = (await r.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string }
  if (!r.ok || !body.access_token) throw Object.assign(new Error(`exchange: HTTP ${r.status} ${body.error ?? ''} ${body.error_description ?? ''}`), { status: r.status, code: body.error })
  return body.access_token
}

const claims = (t: string) => JSON.parse(Buffer.from(t.split('.')[1] ?? '', 'base64url').toString()) as Record<string, unknown>

export interface RoleAgent {
  /** Realm token'ı (≤5 dk): REST'e `Authorization: Bearer`. */
  token: string
  /** Olaylardaki ad: `a1@<handle>`. */
  id: string
  session: string
  /** Token'ı tazeler (5 dakikayı geçen testler için). */
  refresh(): Promise<string>
}

/**
 * Kişinin `name` agent'ı olarak, bu org'da, bir MCP oturumu içinde. `app` verilirse `clave_session_start { as }`'in REST
 * adımı da yapılır (`POST /sessions/start`): agent plana girer (profil), oturum günlüğe.
 */
export async function roleAgent(s: DevSession, orgId: string, name: string, o: { session?: string; connection?: Connection; app?: { request(path: string, init: RequestInit): Response | Promise<Response> } } = {}): Promise<RoleAgent> {
  const c = o.connection ?? await connect(s, orgId)
  const session = o.session ?? randomBytes(16).toString('base64url')
  const token = await exchange(s, c, { agent: name, session })
  const actor = String(claims(token).actor ?? '')
  const a: RoleAgent = {
    token, session, id: actor.replace(/^agent:/, ''),
    refresh: async () => (a.token = await exchange(s, c, { agent: name, session })),
  }
  if (o.app) {
    const r = await o.app.request('/sessions/start', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' })
    if (!r.ok) throw new Error(`sessions/start: HTTP ${r.status} ${await r.text()}`)
  }
  return a
}
