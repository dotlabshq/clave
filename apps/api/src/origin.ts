// İşi kim yaptı (ADR-0015): agent'ın yazdığı olayın `metadata`'sı kişiyi, MCP oturumunu, istemciyi, worker'ı (pencere) ve
// project'i taşır. Sunucu doldurur: kişi, oturum ve istemci doğrulanmış token'dan (principal.ts), worker ve project o
// oturumun `session_start`'ta yazılan kaydından (clave_sessions). Agent'ın yazdığı `via` etiketi buraya karışmaz.
//
// İstek bağlamı AsyncLocalStorage ile gelir (orgScoped açar, setup.ts `emit` okur): yazan her yol aynı bilgiyi taşır,
// çağrı yerleri değişmez. Gösterim içindir; arama hatası yazmayı durdurmaz.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { FoldBase } from '@baseworks/foldbase'
import { parseAgentId, streamIds } from '@clave/schema'
import type { Who } from './principal'

export interface Worker { worker: string; project: string | null }
interface Origin { who: Extract<Who, { kind: 'agent' }>; tenant: string; fb: FoldBase }

const store = new AsyncLocalStorage<Origin | null>()
// Oturumun worker'ı yalnız session_start'ta değişir (tek replica); orası burayı tazeler. Sınır bellek için.
const known = new Map<string, Worker | null>()
const KNOWN_MAX = 10_000
const keyOf = (tenant: string, session: string) => `${tenant}/${session}`

/** Doğrulanmış istemci adı: bağlantının agent'ı (`agent:claude-code@ada` → `claude-code`); yoksa boş. */
export const clientOf = (w: Who) => (w.kind === 'agent' && w.act ? parseAgentId(w.act.replace(/^agent:/, '')).name : '')

/** Bu isteğin yazdığı agent olayları kimin, hangi pencerenin; kişi isteğinde bağlam boştur. */
export const withOrigin = <T>(who: Who, tenant: string, fb: FoldBase, f: () => T): T =>
  store.run(who.kind === 'agent' ? { who, tenant, fb } : null, f)

export function rememberWorker(tenant: string, session: string, w: Worker | null) {
  if (known.size >= KNOWN_MAX) known.delete(known.keys().next().value!)
  known.set(keyOf(tenant, session), w)
}

async function workerOf(o: Origin, session: string): Promise<Worker | null> {
  const k = keyOf(o.tenant, session)
  if (known.has(k)) return known.get(k)!
  try {
    const { rows } = await o.fb.query<{ id: string; worker?: string | null; project?: string | null }>('clave_sessions', { where: { id: { eq: streamIds.session(session) } }, limit: 1 })
    const r = rows[0], w = r?.worker ? { worker: r.worker, project: r.project || null } : null
    rememberWorker(o.tenant, session, w)
    return w
  } catch (e) {
    console.warn(`clave-api: could not read the worker of a session (${(e as Error).message})`)
    return null
  }
}

/** Bu isteğin penceresi (whoami): agent anahtarını unuttuysa buradan öğrenir. */
export const currentWorker = async (): Promise<string | null> => {
  const o = store.getStore()
  return o?.who.sessionId ? (await workerOf(o, o.who.sessionId))?.worker ?? null : null
}

/** Olayın metadata'sı; yalnız isteği yapan agent'ın kendi olaylarında (lease'i sistem düşürür, o agent'ın işi değildir). */
export async function originMeta(actor: string): Promise<Record<string, string> | undefined> {
  const o = store.getStore()
  if (!o || actor !== `agent:${o.who.agent}`) return undefined
  const session = o.who.sessionId, client = clientOf(o.who), w = session ? await workerOf(o, session) : null
  return {
    person: `user:${o.who.person}`, ...(session ? { session } : {}), ...(client ? { client } : {}),
    ...(w ? { worker: w.worker, ...(w.project ? { project: w.project } : {}) } : {}),
  }
}
