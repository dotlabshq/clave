// Kim istiyor (#174): kimliği baseworks doğrular. `requireAuth` (@baseworks/auth 2.4) realm JWT'sini doğrular,
// API token'ını (`bwt_`) auth'ta realm token'ına çevirir; principal'ı (`c.get('principal')`) o yazar. clave'in
// kendi doğrulaması ve token önbelleği yok (eski W5 katmanı gitti).
//
// clave'in bakışı (`c.get('who')`) bunun üstüne ince bir okuma:
//  - kişi (human): web oturumu (`via: session`) ya da kişisel API token'ı;
//  - agent: kişinin agent'ı. MCP'de OAuth bağlantısı (`claude-code@ada`) ya da onun adına çalışan rol agent'ı
//    (`software@ada`, token'da `act` = bağlantı, `sid` = MCP oturumu). Rolü clave'de her zaman `agent`.
//    baseworks 0.12: OAuth token'ı her zaman çalışan agent'ı (sub) ve bağlantıyı (`act`) taşır; bağlantı hiçbir
//    zaman kişi olarak okunmaz. Kişi kendisi olarak yalnız kendi oturumuyla (ya da API token'ıyla) çalışır.
// Org anahtarı (machine) ve servis token'ı clave'e giremez.
import type { Context, Next } from 'hono'
import type { Principal } from '@baseworks/auth/principal'
import { requireAuth } from '@baseworks/auth/hono'

export type Who =
  /** session: web oturumu; token: kişisel API token'ı (`orgId` token'ın org bağlamı, varsa). */
  | { kind: 'user'; userId: string; via: 'session' | 'token'; orgId?: string }
  /**
   * Kişinin agent'ı. `agent` olaylardaki ad (`software@ada`, iam'ın actor'ından); `agentId` iam'daki değişmez id.
   * `act`: rol agent'ı bir bağlantı üzerinden çalışıyor (bağlantının actor'ı); `sessionId`: MCP oturumu.
   */
  | { kind: 'agent'; agent: string; agentId: string; person: string; orgId?: string; credentialId?: string; act?: string; sessionId?: string }

declare module 'hono' {
  interface ContextVariableMap {
    who: Who
    /** Agent'ın org'daki yetkisi (org-service: kişinin rolü ∩ erişim ∩ agent'ın durumu); clave'deki rolü `agent`. */
    agentOrgRole?: string
  }
}

const SETUP = new Set(['owner', 'admin'])
/**
 * Plan kurulumu (#174, operatör kararı b): kişi sahip/yönetici ise; agent ise org-service'in ona verdiği yetki sahip/yönetici
 * ise. Karar, cevap ve review her zaman insanın (ADR-0010); onlar bu yardımcıyı kullanmaz.
 */
export const maySetUp = (c: Context) => {
  const role = c.get('orgRole') as string
  return SETUP.has(role) || (role === 'agent' && SETUP.has(c.get('agentOrgRole') ?? ''))
}

const strip = (actor: string, prefix: string) => (actor.startsWith(prefix) ? actor.slice(prefix.length) : actor)

/** baseworks principal'ından clave'in bakışı; giremeyen için null. */
export function whoOf(p: Principal): Who | null {
  if (p.kind === 'human') {
    return p.via === 'session' ? { kind: 'user', userId: p.id, via: 'session' } : { kind: 'user', userId: p.id, via: 'token', ...(p.org_id ? { orgId: p.org_id } : {}) }
  }
  if (p.kind === 'agent' && p.on_behalf_of) {
    return {
      kind: 'agent', agent: strip(p.actor, 'agent:'), agentId: p.id, person: strip(p.on_behalf_of, 'user:'),
      ...(p.org_id ? { orgId: p.org_id } : {}), ...(p.credential_id ? { credentialId: p.credential_id } : {}),
      ...(p.act ? { act: p.act.actor } : {}), ...(p.session_id ? { sessionId: p.session_id } : {}),
    }
  }
  return null
}

/** requireAuth, sonra clave'in bakışı. Org anahtarı ve servis token'ı 403. */
export function authenticate() {
  return (c: Context, next: Next) =>
    requireAuth(c, async () => {
      const who = whoOf(c.get('principal'))
      if (!who) return void (c.res = c.json({ error: 'forbidden', message: 'This kind of credential cannot be used with clave' }, 403))
      c.set('who', who)
      await next()
    })
}

/** Olayın actor'ı: `agent:<ad>` (software@ada) ya da `user:<id>`. */
export function actorOf(c: Context): string {
  const w = c.get('who')
  return w.kind === 'agent' ? `agent:${w.agent}` : `user:${w.userId}`
}

/** Yalnız web oturumu: org-service ve iam'ın kişisel sayfaları kişinin kendi oturumunu ister. */
export async function sessionOnly(c: Context, next: Next) {
  const w = c.get('who')
  if (w?.kind === 'user' && w.via === 'session') return next()
  return c.json({ error: 'forbidden', message: 'This needs a web session' }, 403)
}

/** Diğer servislere giden token: realm token'ı (bwt_ asla ilerlemez). */
export const realmTokenOf = (c: Context) => c.get('realm_token')
