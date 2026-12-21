// Agent'lar (#174): kimlik iam'ın, org'daki durumu (onay, askı) org-service'in. clave yalnız kendi iş modelini tutar:
// agent'ın plandaki profili (birim, tür, açıklama) ve MCP oturumlarının günlüğü.
//
// Rol agent'ı (`software@ada`) iam'da ilk `session_start { as }` ile açılır; clave aynı anda plandaki profilini
// yazar (`AgentRegistered`, birim takım adıyla eşleşen). Kayıt, onay, askı ve agent token'ı clave'de yok: org'un Agents
// sekmesi ve kişinin iam Agents sayfası. Eski kayıtlardaki `state` artık okunmaz.
//
// Kişisel token (`cli`) kullanıcının kendi oturumuyla iam'dan alınır (realm sayfaları kapalıyken panel için).
import { Hono, type Context } from 'hono'
import { createIamClient, IamError, type ApiToken } from '@baseworks/iam'
import { Agent, Session, agentIdOfStream, parseAgentId, streamIds } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { actorOf, realmTokenOf } from './principal'
import { Invalid, emit, readSetup, str, text, version } from './setup'
import { capacityOf } from './load'
import type { BaseContext } from '@baseworks/extensions'
import { guard, type ClaveExtensions } from './extensions'
import { secretLike } from './memory'
import { clientOf, rememberWorker } from './origin'
import { readProjectSettings } from './project-settings'

const EDITORS = new Set(['owner', 'admin'])
const PEOPLE = new Set(['owner', 'admin', 'member'])

type Row = Record<string, unknown> & { id: string }
const idOf = (a: Row) => agentIdOfStream(a.id)
/** Kaldırılmış kayıt (AgentRemoved) hiçbir listede yoktur. */
export const present = (a: Row) => !a.removed_at && str(a.state) !== 'removed'
const param = (c: Context, k: string) => c.req.param(k) ?? ''
const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>

/** Token'ın gösterilebilir hali: secret ve hash yok. */
const shown = (t: ApiToken) => ({
  id: t.id, name: t.name, type: t.type, key_prefix: t.key_prefix, org_id: t.org_id,
  created_at: t.created_at, last_used_at: t.last_used_at, expires_at: t.expires_at,
})

function iamFailure(e: unknown): never {
  if (e instanceof IamError) throw new Invalid(`iam_${e.status}`, e.status === 404 ? 'Token not found' : `iam: ${e.message}`, e.status === 404 ? 404 : 409)
  throw e
}

/** Bir MCP oturumu hâlâ açık mı ve son isteği ne zaman (@baseworks/mcp'nin deposundan; mcp.ts verir). */
export type LiveSession = (id: string) => Promise<{ last_seen: number } | null>

/**
 * `session_start`'ın gövdesi (ADR-0015). Söylenmeyen `project` ve `topic` önceki değerinde kalır (aynı oturum ya da aynı
 * worker), `''` siler. `register: false`: bağlantının varsayılan agent'ı, plan profili açılmaz.
 */
export interface SessionStart { project?: string | null; client?: string; topic?: string; worker?: string; register?: boolean }

const TOPIC_MAX = 80
/** Worker'ın son oturumu; anahtar yalnız aynı kişide geçer, başkasınınki de yokmuş gibi 404. */
async function lastSessionOf(fb: ReturnType<FoldBaseSource>, c: Context, key: string): Promise<Row> {
  const w = c.get('who'), person = `user:${w.kind === 'agent' ? w.person : w.userId}`
  const rows = key ? (await fb.query<Row>('clave_sessions', { where: { worker: { eq: key } }, sort: ['-started_at'], limit: 1 })).rows : []
  if (!rows[0] || str(rows[0].person) !== person) throw new Invalid('unknown_worker', 'No worker of yours has this key: call clave_session_start without worker to get a new one', 404)
  return rows[0]
}
/** Pencerenin önceki rolü ve project'i (`clave_session_start { worker }`, `as` söylenmeden). */
export async function readWorker(fb: ReturnType<FoldBaseSource>, c: Context, key: string) {
  const s = await lastSessionOf(fb, c, key)
  return { worker: key, agent: str(s.agent), project: str(s.project) || null, topic: str(s.topic) }
}

/**
 * Rol agent'ı olarak gelen istek (MCP `clave_session_start`): plandaki profili yoksa yazar, oturumu günlüğe açar.
 * Profilin birimi: anahtarı ya da adı takım adıyla eşleşen birim; yoksa boş (panelden verilir). Kaldırılmış bir
 * profil yeniden açılır (iam aynı adı yeniden açtıysa kişi istemiştir).
 *
 * Yeni ad yazılmadan önce eklentilere sorulur (`register_agent`, plan limiti: #287); ret `refused` ile döner ve hiçbir
 * şey yazılmaz. Var olan agent hiç sorulmaz: limit yalnız yenileri durdurur.
 */
export async function startAgentSession(fb: ReturnType<FoldBaseSource>, c: Context, b: SessionStart,
  exts?: ClaveExtensions | null, base?: BaseContext): Promise<{ agent: string; registered: boolean; worker: string | null; project: string | null; topic: string } | { refused: { status: number; body: Record<string, unknown> } }> {
  const w = c.get('who')
  if (w.kind !== 'agent') throw new Invalid('agent_required', 'Only an agent starts an agent session', 403)
  const { name, handle } = parseAgentId(w.agent)
  const stream = streamIds.agent(name, handle)
  // Yazmadan önce doğrula: geçersiz worker ya da konu hiçbir iz bırakmasın.
  const given = str(b.worker), prev = given ? await lastSessionOf(fb, c, given) : null
  const key = str(b.project).slice(0, 60)
  if (key && !(await readProjectSettings(fb)).has(key)) throw new Invalid('not_found', 'No such project', 404)
  const topicIn = b.topic === undefined ? undefined : text(b.topic, 'topic', 0, TOPIC_MAX)
  if (topicIn && secretLike(topicIn)) throw new Invalid('secret_like', 'topic looks like it contains a secret (token, key or password)')
  const rows = (await fb.query<Row>('clave_agents', { limit: 1000 })).rows
  let registered = false
  if (b.register !== false && !rows.some((a) => a.id === stream && present(a))) {
    const refused = base ? await guard(exts, 'register_agent', base, { agentName: w.agent }) : null
    if (refused) return { refused }
    const units = (await readSetup(fb)).units.filter((u) => !u.archived)
    const unit = units.find((u) => u.key === name || u.name.trim().toLowerCase() === name)?.key ?? ''
    await emit(fb, Agent, stream, 'AgentRegistered', {
      name, unit, kind: 'unit', tools: [], description: '', owner: `user:${w.person}`, handle, state: 'active',
    }, actorOf(c), await version(fb, stream))
    registered = true
  }
  if (!w.sessionId) return { agent: w.agent, registered, worker: null, project: key || null, topic: topicIn ?? '' }
  const ses = streamIds.session(w.sessionId), v = await version(fb, ses)
  const cur = v === 0 ? null : (await fb.query<Row>('clave_sessions', { where: { id: { eq: ses } }, limit: 1 })).rows[0] ?? null
  const from = prev ?? cur
  const next = {
    agent: w.agent, project: (b.project == null ? str(from?.project) : key) || null,
    topic: topicIn ?? str(from?.topic), worker: given || str(cur?.worker) || streamIds.worker(),
  }
  // Önce bellek: bu oturumun olayı da yeni worker'ı taşısın.
  rememberWorker(c.get('orgId'), w.sessionId, { worker: next.worker, project: next.project })
  if (v === 0) {
    await emit(fb, Session, ses, 'SessionStarted', {
      ...next, person: `user:${w.person}`, client: clientOf(w) || str(b.client).slice(0, 60), credential: w.credentialId ?? '', at: Date.now(),
    }, actorOf(c), 0)
  } else if (!cur || cur.ended_at || (['agent', 'project', 'topic', 'worker'] as const).some((k) => str(cur[k]) !== str(next[k]))) {
    await emit(fb, Session, ses, 'SessionUpdated', { ...next, at: Date.now() }, actorOf(c), v)
  }
  return { agent: w.agent, registered, worker: next.worker, project: next.project, topic: next.topic }
}

/**
 * `/agents`: önünde orgScoped. Plandaki profiller ve açık oturumlar. Sahip/yönetici herkesinkini görür, üye kendininkini;
 * gözlemci ve agent giremez. Onay ve askı org'un Agents sekmesinde (org-service), bağlantılar kişinin iam Agents sayfasında.
 */
export function agentRoutes(fbSource: FoldBaseSource, liveSession: LiveSession) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))

  app.use('*', async (c, next) => {
    const role = c.get('orgRole') as string
    if (role === 'agent') return c.json({ error: 'forbidden', message: 'An agent cannot manage agents' }, 403)
    if (!PEOPLE.has(role)) return c.json({ error: 'forbidden', message: 'Viewers cannot manage agents' }, 403)
    return next()
  })
  const manager = (c: Context) => EDITORS.has(c.get('orgRole') as string)
  const me = (c: Context) => { const w = c.get('who'); return `user:${w.kind === 'agent' ? w.person : w.userId}` }
  const rowsOf = async (c: Context) => (await fbOf(c).query<Row>('clave_agents', { limit: 1000 })).rows.filter(present)
  /** Bitmemiş oturumlar, yeniden eskiye; `live`: MCP deposunda hâlâ açık (deploy'da düşenler live değildir). */
  const liveSessions = async (c: Context) => {
    const rows = (await fbOf(c).query<Row>('clave_sessions', { limit: 1000 })).rows.filter((s) => !s.ended_at)
    return (await Promise.all(rows.map(async (s) => {
      const id = s.id.replace(/^ses-/, ''), open = await liveSession(id)
      return {
        id, person: str(s.person), agent: str(s.agent), project: str(s.project) || null, topic: str(s.topic), worker: str(s.worker) || null, client: str(s.client),
        credential: str(s.credential) || null, started_at: Number(s.started_at), live: !!open, last_seen: open ? open.last_seen : null,
      }
    }))).sort((a, b) => b.started_at - a.started_at)
  }

  app.get('/', async (c) => {
    const rows = (await rowsOf(c)).filter((a) => manager(c) || str(a.owner) === me(c))
    const sessions = await liveSessions(c)
    const agents = rows.map((a) => ({
      id: idOf(a), name: str(a.name), handle: str(a.handle), owner: str(a.owner) || null,
      sessions: sessions.filter((s) => s.agent === idOf(a)),
      unit: str(a.unit), kind: str(a.kind), description: str(a.description), capacity: capacityOf(a.capacity),
    })).sort((a, b) => a.id.localeCompare(b.id))
    return c.json({ agents, manage: manager(c), me: me(c) })
  })

  // Oturumlar: `GET /agents/sessions` bitmemişler (üye kendininkiler). Kapatmak bağlantıyı iptal etmektir (iam Agents);
  // `POST /agents/sessions/:id/end` yalnız günlükte kapatır (deploy'da düşmüş, açık kalmış satırlar).
  app.get('/sessions', async (c) => c.json({ sessions: (await liveSessions(c)).filter((s) => manager(c) || s.person === me(c)) }))
  app.post('/sessions/:id/end', async (c) => {
    const id = param(c, 'id'), fb = fbOf(c), stream = streamIds.session(id)
    const row = (await fb.query<Row>('clave_sessions', { limit: 1000 })).rows.find((s) => s.id === stream)
    if (!row) throw new Invalid('not_found', 'No such session', 404)
    if (!manager(c) && str(row.person) !== me(c)) throw new Invalid('not_yours', 'This session is someone else\'s', 403)
    if (!row.ended_at) await emit(fb, Session, stream, 'SessionEnded', { at: Date.now(), reason: 'ended' }, actorOf(c), await version(fb, stream))
    return c.json({ id, ended: true })
  })

  // Profilin birimi, türü, açıklaması (plan modeli): sahibi ya da sahip/yönetici.
  app.patch('/:name', async (c) => {
    const id = decodeURIComponent(param(c, 'name')), fb = fbOf(c)
    const row = (await rowsOf(c)).find((a) => idOf(a) === id)
    if (!row) throw new Invalid('not_found', 'No such agent', 404)
    if (!manager(c) && str(row.owner) !== me(c)) throw new Invalid('not_yours', `${id} belongs to someone else`, 403)
    const b = await body(c)
    const unit = b.unit === undefined ? str(row.unit) : str(b.unit)
    if (unit && !(await readSetup(fb)).units.some((u) => u.key === unit)) throw new Invalid('invalid_unit', 'No such unit')
    const kind = b.kind === undefined ? str(row.kind) : str(b.kind)
    if (!['unit', 'worker', 'research', 'periodic'].includes(kind)) throw new Invalid('invalid_kind', 'kind must be unit, worker, research or periodic')
    const description = b.description === undefined ? str(row.description) : text(b.description, 'desc', 0, 300)
    // Kapasite (ADR-0016): aynı anda kaldırabileceği iş sayısı; null temizler. Sınır değil, yük gösterimi.
    const capacity = b.capacity === undefined ? capacityOf(row.capacity) : capacityOf(b.capacity)
    if (b.capacity !== undefined && b.capacity !== null && (capacity === null || capacity > 999)) throw new Invalid('invalid_capacity', 'capacity must be a whole number from 1 to 999, or null')
    const { name, handle } = parseAgentId(id)
    if (b.unit !== undefined || b.kind !== undefined || b.description !== undefined || b.capacity === undefined)
      await emit(fb, Agent, row.id, 'AgentRegistered', { name, unit, kind: kind as 'unit', tools: [], description, owner: str(row.owner), handle, state: 'active' }, actorOf(c), await version(fb, row.id))
    if (b.capacity !== undefined && capacity !== capacityOf(row.capacity))
      await emit(fb, Agent, row.id, 'AgentCapacitySet', { capacity, by: actorOf(c), at: Date.now() }, actorOf(c), await version(fb, row.id))
    return c.json({ id, unit, kind, description, capacity })
  })

  // Profili kaldırma (sahip/yönetici): plandan düşer; iam'daki agent ve org'daki durumu yerinde kalır.
  app.post('/:name/remove', async (c) => {
    if (!manager(c)) throw new Invalid('forbidden', 'Only owners and admins remove agents', 403)
    const id = decodeURIComponent(param(c, 'name')), fb = fbOf(c)
    const row = (await rowsOf(c)).find((a) => idOf(a) === id)
    if (!row) throw new Invalid('not_found', 'No such agent', 404)
    await emit(fb, Agent, row.id, 'AgentRemoved', { by: actorOf(c), at: Date.now() }, actorOf(c), await version(fb, row.id))
    return c.json({ id, removed: true })
  })

  return app
}

/**
 * `/me/tokens`: kişisel token'lar (iam `cli`), kullanıcının KENDİ token'ıyla; yalnız web oturumu.
 * Oluştururken aktif org token'ın bağlamı olur (orgScoped, POST'ta); token'la gelen istek o org'a gider.
 */
export function myTokenRoutes(iamUrl: string | null) {
  const app = new Hono()
  const iam = (c: Context) => {
    if (!iamUrl) throw new Invalid('unavailable', 'API tokens are off in this environment (no iam)', 409)
    return createIamClient({ baseUrl: iamUrl, token: realmTokenOf(c) })
  }

  app.get('/', async (c) => c.json({ tokens: (await iam(c).listTokens().catch(iamFailure)).filter((t) => t.type === 'cli').map(shown) }))
  app.post('/', async (c) => {
    const name = text((await body(c)).name, 'name', 2, 40)
    const issued = await iam(c).issueToken({ name, type: 'cli', org_id: c.get('orgId') as string }).catch(iamFailure)
    return c.json({ token: shown(issued.token), secret: issued.secret }, 201)
  })
  app.delete('/:id', async (c) => {
    await iam(c).revokeToken(param(c, 'id')).catch(iamFailure)
    return c.json({ ok: true })
  })
  return app
}
