// Eklentiler (@baseworks/extensions, #285): APP_EXTENSIONS'ın adını verdiği modüller, açılışta yüklenir. clave'in
// kendisinde eklenti yok ve gerekmez: değişken boşken aşağıdaki her kanca boş işlemdir, self-host sınırsızdır.
// Barındırılan servis faturalamayı ve plan limitlerini böyle ekler.
//
// Dört nokta, her biri tek yerde:
//   before  işlemden önce, ret 402/403… ile döner:
//             register_agent                       yeni agent adı plana yazılmadan önce (agents.ts startAgentSession)
//             invite, add_member, change_role,     org-service'in kabul çağrısı (POST /admission, org-service 0.20):
//             create_org                           kişi koltukları realm'de, kontrol org-service'te tek yerde
//   events  işlem bittikten sonra: org.created (POST /orgs), agent.registered
//   routes  /x/<ad>/…, org bağlamından sonra (index.ts)
//   menu    /whoami cevabının `menu` alanı (yalnız eklenti varsa)
//
//   APP_EXTENSIONS           virgülle ayrılmış modül yolları; boş: yok
//   APP_EXTENSIONS_REQUIRED  yüklenmesi şart adlar; yüklenmezse api açılmaz (prod sınırsız açılamaz)
//   EXT_<AD>_<ANAHTAR>       eklentinin kendi ayarları (eklenti okur)
//   ADMISSION_AUDIENCE       org-service'in kabul token'ının audience'ı (varsayılan clave-api)
//   ADMISSION_CALLERS        kabul çağırabilecek servis adları (varsayılan org-service)
import { Hono, type Context } from 'hono'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import {
  isExtensionRefusal,
  loadExtensions,
  type BaseContext,
  type Extension,
  type Extensions,
  type MenuEntry,
  type Principal as ExtPrincipal,
} from '@baseworks/extensions'
import type { Who } from './principal'

/** org-service'in kabul çağrısının gövdesi (org-service 0.20 sözleşmesi, #287). */
export interface Admission {
  action: 'invite' | 'add_member' | 'change_role' | 'create_org'
  org_id: string | null
  role: 'owner' | 'admin' | 'member' | 'viewer'
  from_role: string | null
  actor: { user_id: string; actor?: string }
  /** En eski sahip (create_org'da açan) ve sahip olduğu org'lar, en eskisi önce. Sahipsiz org'da null. */
  owner: { user_id: string; org_ids: string[] } | null
  usage: { members: Record<string, number>; invitations: Record<string, number> } | null
}

/** Limit reddinin ayrıntısı: 402 gövdesine `error` ve `message` ile birlikte girer. */
export interface RefusalDetail { key: string; count: number; max: number; plan: string; billing_url: string }

/** Eklentinin clave'e sorabildikleri, salt okunur. Yazılar herkes gibi API'den geçer. */
export interface ExtensionServices {
  /** Org-service'in kabul çağrısı (invite, add_member, change_role, create_org); diğer işlemlerde null. */
  admission(): Admission | null
  /** Org'da plana kayıtlı, kaldırılmamış agent sayısı (register_agent'ta yeni ad henüz sayılmaz). */
  agentCount(): Promise<number>
  /** register_agent'ta kaydı istenen agent adı (`software@ada`); diğerlerinde null. */
  agentName(): string | null
  /** Org'un adı (org-service'ten); bilinmiyorsa undefined. */
  orgName(): Promise<string | undefined>
  /** İsteği yapan kişi kendisi olarak (agent değil) geldiyse kimliği ve e-postası. */
  caller(): Promise<{ user_id: string; email?: string } | null>
  /** Bir limit reddinin ayrıntısını 402 gövdesine koyar; ardından `throw host.refuse('limit_reached', …, { status: 402 })`. */
  detail(d: RefusalDetail): void
}

export const OPERATIONS = ['register_agent', 'invite', 'add_member', 'change_role', 'create_org'] as const
export const EVENTS = ['org.created', 'agent.registered'] as const
export const PLACEMENTS = ['main', 'settings', 'account', 'status'] as const

/** İsteğe bağlı, clave'in verdiği: org-service ve plan okuyan yardımcılar. Test sahtesini verir. */
export interface RequestFacts {
  agentCount?: () => Promise<number>
  orgName?: () => Promise<string | undefined>
  caller?: () => Promise<{ user_id: string; email?: string } | null>
}

interface Extra {
  facts: RequestFacts
  admission: Admission | null
  agentName: string | null
  detail: RefusalDetail | null
}
const extra = new WeakMap<BaseContext, Extra>()

export type ClaveExtensions = Extensions<ExtensionServices>

export function loadClaveExtensions(env: Record<string, string | undefined>, loaded: Extension<ExtensionServices>[] = []): Promise<ClaveExtensions> {
  return loadExtensions<ExtensionServices>({
    modules: env.APP_EXTENSIONS,
    extensions: loaded,
    env,
    required: env.APP_EXTENSIONS_REQUIRED,
    api_version: 1,
    points: { operations: [...OPERATIONS], events: [...EVENTS], placements: [...PLACEMENTS] },
    services: (_name, base) => ({
      admission: () => extra.get(base)?.admission ?? null,
      agentName: () => extra.get(base)?.agentName ?? null,
      agentCount: () => extra.get(base)?.facts.agentCount?.() ?? Promise.resolve(0),
      orgName: () => extra.get(base)?.facts.orgName?.().catch(() => undefined) ?? Promise.resolve(undefined),
      caller: () => extra.get(base)?.facts.caller?.() ?? Promise.resolve(null),
      detail: (d) => { const x = extra.get(base); if (x) x.detail = d },
    }),
    log: console,
  })
}

/** Yüklü eklenti var mı: yoksa her yol kısa devre yapar. */
export const active = (exts: ClaveExtensions | null | undefined): exts is ClaveExtensions => !!exts && exts.list().length > 0

/** ADR 0004 adlarıyla çağıran. */
function principalOf(who: Who, role?: string): ExtPrincipal {
  return who.kind === 'agent'
    ? { kind: 'agent', actor: `agent:${who.agent}`, actor_id: who.agentId, ...(who.act ? { act: { sub: who.act } } : {}), ...(role ? { role } : {}) }
    : { kind: 'human', actor: `user:${who.userId}`, actor_id: who.userId, ...(role ? { role } : {}) }
}

const MANAGE = new Set(['owner', 'admin'])
/** Eklentinin sorduğu yetkiler: clave'de bir PDP yok, rol yeter. `billing.manage` ve `settings.manage` sahip/yönetici. */
const canOf = (role: string | undefined) => (action: string) =>
  action === 'member' ? !!role && role !== 'viewer' : MANAGE.has(role ?? '')

/** Bir isteğin taban bağlamı (org bağlamından sonra). Her isteğe yenisi: ayarlar onun ömrünce önbellekte. */
export function baseOf(c: Context, facts: RequestFacts = {}, org?: { id: string; role: string }): BaseContext {
  const ctxRole = (c.get('orgRole') as string | undefined) === 'agent' ? c.get('agentOrgRole') : (c.get('orgRole') as string | undefined)
  const role = org?.role ?? ctxRole
  const base: BaseContext = {
    org: { id: org?.id ?? (c.get('orgId') as string) },
    principal: principalOf(c.get('who'), role),
    can: canOf(role),
    ...(c.get('request_id') ? { request_id: c.get('request_id') } : {}),
  }
  extra.set(base, { facts, admission: null, agentName: null, detail: null })
  return base
}

/** Eklentinin reddi → clave'in hata gövdesi; limitte ayrıntısıyla. Ret değilse null. */
export function refusalBody(e: unknown, base?: BaseContext): { status: number; body: Record<string, unknown> } | null {
  if (!isExtensionRefusal(e)) return null
  const d = base ? extra.get(base)?.detail : null
  return { status: e.status, body: { error: e.code, message: e.message, ...(d ?? {}) } }
}

/**
 * Bir işlemden önce eklentilere sor. Eklenti yoksa hiçbir şey yapmaz. Ret, `refusalBody` ile cevaba çevrilir:
 * çağıran `const r = await guard(...); if (r) return c.json(r.body, r.status)`.
 */
export async function guard(exts: ClaveExtensions | null | undefined, operation: (typeof OPERATIONS)[number], base: BaseContext,
  set: Partial<Pick<Extra, 'admission' | 'agentName'>> = {}): Promise<{ status: number; body: Record<string, unknown> } | null> {
  if (!active(exts)) return null
  const x = extra.get(base)
  if (x) Object.assign(x, set)
  try {
    await exts.before(operation, base)
    return null
  } catch (e) {
    const r = refusalBody(e, base)
    if (r) return r
    throw e
  }
}

/** İşlem bittikten sonra: eklentilerin `on`'ları cevabı beklemeden çalışır. */
export function emit(exts: ClaveExtensions | null | undefined, type: (typeof EVENTS)[number], id: string, data: Record<string, unknown>, base: BaseContext) {
  if (!active(exts)) return
  exts.emit({ id, type, ...data }, base)
}

export async function menuOf(exts: ClaveExtensions | null | undefined, base: BaseContext): Promise<MenuEntry[]> {
  return active(exts) ? exts.menu(base) : []
}

/** Kabul çağrısının token doğrulayıcısı: auth'un JWKS'i, issuer'ı, audience ve çağıran adı. */
export interface AdmissionVerifier {
  keys: JWTVerifyGetKey
  issuer?: string
  audience: string
  callers: string[]
}

export function admissionVerifierFromEnv(env: Record<string, string | undefined>): AdmissionVerifier | null {
  if (!env.AUTH_JWKS_URI) return null
  return {
    keys: createRemoteJWKSet(new URL(env.AUTH_JWKS_URI)),
    ...(env.AUTH_SERVICE_ISSUER || env.AUTH_ISSUER ? { issuer: env.AUTH_SERVICE_ISSUER || env.AUTH_ISSUER } : {}),
    audience: env.ADMISSION_AUDIENCE || 'clave-api',
    callers: (env.ADMISSION_CALLERS || 'org-service').split(',').map((s) => s.trim()).filter(Boolean),
  }
}

const ACTIONS = new Set(['invite', 'add_member', 'change_role', 'create_org'])
const ROLES = new Set(['owner', 'admin', 'member', 'viewer'])

function admissionOf(v: unknown): Admission | null {
  const b = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const owner = (b.owner && typeof b.owner === 'object' ? b.owner : null) as Record<string, unknown> | null
  const actor = (b.actor && typeof b.actor === 'object' ? b.actor : {}) as Record<string, unknown>
  if (!ACTIONS.has(b.action as string) || !ROLES.has(b.role as string)) return null
  if (owner && (typeof owner.user_id !== 'string' || !Array.isArray(owner.org_ids))) return null
  if (typeof actor.user_id !== 'string') return null
  if (b.action !== 'create_org' && typeof b.org_id !== 'string') return null
  const counts = (o: unknown) => Object.fromEntries(Object.entries((o && typeof o === 'object' ? o : {}) as Record<string, unknown>)
    .filter(([k, n]) => ROLES.has(k) && Number.isInteger(n) && (n as number) >= 0)) as Record<string, number>
  const u = b.usage && typeof b.usage === 'object' ? (b.usage as Record<string, unknown>) : null
  return {
    action: b.action as Admission['action'],
    org_id: typeof b.org_id === 'string' ? b.org_id : null,
    role: b.role as Admission['role'],
    from_role: typeof b.from_role === 'string' ? b.from_role : null,
    actor: { user_id: actor.user_id, ...(typeof actor.actor === 'string' ? { actor: actor.actor } : {}) },
    owner: owner ? { user_id: owner.user_id as string, org_ids: (owner.org_ids as unknown[]).filter((x): x is string => typeof x === 'string') } : null,
    usage: u ? { members: counts(u.members), invitations: counts(u.invitations) } : null,
  }
}

/**
 * `POST /admission`: org-service'in (0.20) davet, üye ekleme, rol değişikliği ve org açılışından önce sorduğu yer.
 * Kişinin değil servisin token'ıyla gelir (ES256, auth'un JWKS'i, aud = ADMISSION_AUDIENCE, sub = org-service): clave'in
 * kişi doğrulamasından geçmez, bu yüzden index.ts onu kimlik ara katmanının dışında tutar. Eklenti yoksa her şeye 204.
 * org-service yalnız 402'yi ret sayar; başka her cevapta (401 dahil) işlem geçer.
 */
export function admissionRoutes(exts: ClaveExtensions | null | undefined, verifier: AdmissionVerifier | null) {
  const app = new Hono()
  app.post('/', async (c) => {
    // Yalnız iç ağdan (org-service doğrudan çağırır). Gateway /v1/mcp önekini silerken X-Forwarded-Prefix ekler: o
    // yoldan gelen istek dışarıdandır, cevapsız 404 (token denenmez, log yazılmaz).
    if (c.req.header('x-forwarded-prefix')) return c.json({ error: 'not_found' }, 404)
    if (!verifier) {
      if (active(exts)) console.warn('clave-api: admission asked but AUTH_JWKS_URI is not set; plan limits are not applied')
      return c.json({ error: 'not_found' }, 404)
    }
    const token = (c.req.header('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    let sub: string
    try {
      const { payload } = await jwtVerify(token, verifier.keys, {
        audience: verifier.audience, ...(verifier.issuer ? { issuer: verifier.issuer } : {}), algorithms: ['ES256'],
      })
      sub = String(payload.sub ?? '')
    } catch (e) {
      // Sessiz 401 limit yok demektir (org-service 401'de işlemi geçirir): neden her seferinde loglanır, token asla.
      console.warn(`clave-api: admission refused a token (${token ? (e as Error).name + ': ' + (e as Error).message : 'no token'}); org-service lets the action through, so plan limits are not applied`)
      return c.json({ error: 'unauthenticated', message: 'A service token from auth is needed' }, 401)
    }
    if (!verifier.callers.includes(sub)) {
      console.warn(`clave-api: admission refused caller ${sub} (ADMISSION_CALLERS: ${verifier.callers.join(',')}); plan limits are not applied to it`)
      return c.json({ error: 'forbidden', message: `${sub} may not ask for admission` }, 403)
    }
    const a = admissionOf(await c.req.json().catch(() => null))
    if (!a) return c.json({ error: 'invalid_body', message: 'Not an admission request' }, 400)
    if (!active(exts)) return c.body(null, 204)
    const base: BaseContext = {
      org: { id: a.org_id ?? '' },
      principal: { kind: 'human', actor: `user:${a.actor.user_id}`, actor_id: a.actor.user_id },
      // Kabulde yetki sorusu yok: org-service yetkiyi kendi verdi, burada yalnız limit sorulur.
      can: () => false,
      ...(c.req.header('X-Request-Id') ? { request_id: c.req.header('X-Request-Id') } : {}),
    }
    extra.set(base, { facts: {}, admission: null, agentName: null, detail: null })
    const r = await guard(exts, a.action, base, { admission: a })
    if (r) return c.json(r.body, r.status as 402)
    return c.body(null, 204)
  })
  return app
}
