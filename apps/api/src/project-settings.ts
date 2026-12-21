// Project settings (ADR-0013 faz 1): lead, varsayılan reviewer, ask/handoff hedefleri, onaycılar, freeze, memory politikası.
// `ProjectSettingsChanged` ayarların TAM halini taşır; null "parent'tan al" demektir (sub-project, ADR-0012), top-level'da
// varsayılan. Etkin değer alan alan hesaplanır: kendi → parent → varsayılan. Kişi alanları ref ya da agent adı.
//
// Yazan: owner, admin ve project'in etkin lead'i; lead `lead` alanını değiştiremez (kendini ya da başkasını atayamaz).
// Freeze açıkken o project'in (ve sub-project'lerinin) işlerinde Class A istek 409 `frozen` (approvals.ts).
import { Hono, type Context } from 'hono'
import type { FoldBase } from '@baseworks/foldbase'
import { Project, streamIds } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { actorOf } from './principal'
import { actorCtx } from './approvals'
import { isUserRef, resolvePerson, type Resolver } from './people-refs'
import { Invalid, emit, str, text, version } from './setup'
import { capacityOf } from './load'

const LIMIT = 10_000
const MAX_REFS = 20
const EDITORS = new Set(['owner', 'admin'])

type Row = Record<string, unknown> & { id: string }
type Freeze = { on: boolean; reason: string; until: number | null }
type MemoryPolicy = { write: 'members' | 'agents' | 'leads'; rulesNeedApproval: boolean }
export type Settings = {
  lead: string | null; reviewer: string | null
  askTargets: string[] | null; handoffTargets: string[] | null
  approvers: { classA: string[] | null; classB: string[] | null }
  freeze: Freeze | null; memory: MemoryPolicy | null
  /** ADR-0016: aynı anda yürüyen iş sayısı; miras alınmaz. */
  capacity: number | null
}
export type Effective = {
  lead: string | null; reviewer: string | null; askTargets: string[]; handoffTargets: string[]
  approvers: { classA: string[]; classB: string[] }; freeze: Freeze; memory: MemoryPolicy; capacity: number | null
}

export const EMPTY: Settings = {
  lead: null, reviewer: null, askTargets: null, handoffTargets: null, approvers: { classA: null, classB: null }, freeze: null, memory: null, capacity: null,
}
const DEFAULTS: Effective = {
  lead: null, reviewer: null, askTargets: [], handoffTargets: [], approvers: { classA: [], classB: [] },
  freeze: { on: false, reason: '', until: null }, memory: { write: 'members', rulesNeedApproval: true }, capacity: null,
}

const json = <T>(v: unknown, fallback: T): T => {
  try { return typeof v === 'string' && v ? (JSON.parse(v) as T) ?? fallback : fallback } catch { return fallback }
}
const ownOf = (r: Row): Settings => Number(r.has_settings ?? 0) !== 1 ? EMPTY : {
  lead: str(r.lead) || null, reviewer: str(r.reviewer) || null,
  askTargets: json<string[] | null>(r.ask_targets, null), handoffTargets: json<string[] | null>(r.handoff_targets, null),
  approvers: json(r.approvers, { classA: null, classB: null }), freeze: json<Freeze | null>(r.freeze, null),
  memory: json<MemoryPolicy | null>(r.memory_policy, null), capacity: capacityOf(r.capacity),
}

export type ProjectSettings = Map<string, { own: Settings; parent: string | null; archived: boolean }>

/** `clave_projects` satırlarından (plan.ts zaten okuyor). */
export function settingsFromRows(rows: Row[]): ProjectSettings {
  return new Map(rows.map((r) => [str(r.slug), { own: ownOf(r), parent: str(r.parent) || null, archived: Number(r.archived ?? 0) === 1 }]))
}

export async function readProjectSettings(fb: FoldBase): Promise<ProjectSettings> {
  return settingsFromRows((await fb.query<Row>('clave_projects', { limit: LIMIT })).rows)
}

/** Alan alan: kendi → parent → varsayılan. `from`: her alanın değerinin nereden geldiği (sayfa gösterir). */
export function effectiveSettings(all: ProjectSettings, key: string): Effective & { from: Record<string, 'own' | 'parent' | 'default'> } {
  const me = all.get(key)?.own ?? EMPTY, parentKey = all.get(key)?.parent, up = (parentKey && all.get(parentKey)?.own) || EMPTY
  const from: Record<string, 'own' | 'parent' | 'default'> = {}
  const pick = <T>(name: string, mine: T | null, theirs: T | null, def: T): T => {
    if (mine !== null) { from[name] = 'own'; return mine }
    if (theirs !== null) { from[name] = 'parent'; return theirs }
    from[name] = 'default'; return def
  }
  return {
    lead: pick('lead', me.lead, up.lead, DEFAULTS.lead), reviewer: pick('reviewer', me.reviewer, up.reviewer, DEFAULTS.reviewer),
    askTargets: pick('askTargets', me.askTargets, up.askTargets, DEFAULTS.askTargets),
    handoffTargets: pick('handoffTargets', me.handoffTargets, up.handoffTargets, DEFAULTS.handoffTargets),
    approvers: {
      classA: pick('approvers.classA', me.approvers.classA, up.approvers.classA, DEFAULTS.approvers.classA),
      classB: pick('approvers.classB', me.approvers.classB, up.approvers.classB, DEFAULTS.approvers.classB),
    },
    freeze: pick('freeze', me.freeze, up.freeze, DEFAULTS.freeze), memory: pick('memory', me.memory, up.memory, DEFAULTS.memory),
    capacity: pick('capacity', me.capacity, null, DEFAULTS.capacity),   // ADR-0016: sub-project miras almaz
    from,
  }
}

/** Freeze şu an etkin mi: açık ve bitişi yok ya da gelmedi. */
export const isFrozen = (f: Freeze, now = Date.now()) => f.on && (f.until === null || f.until > now)

/** Etkin freeze'i açık project'ler: whoami, list_projects ve plan.json gösterir. */
export function activeFreezes(all: ProjectSettings, now = Date.now()) {
  return [...all.keys()].filter((k) => !all.get(k)!.archived).flatMap((k) => {
    const f = effectiveSettings(all, k).freeze
    return isFrozen(f, now) ? [{ project: k, reason: f.reason, until: f.until }] : []
  })
}

// ── Giriş doğrulama: gönderilen alan değişir, gönderilmeyen kalır; null alanı temizler (miras ya da varsayılan).
type Resolve = (text: string, field: string) => Promise<string>
const refs = async (v: unknown, field: string, resolve: Resolve): Promise<string[] | null> => {
  if (v === null) return null
  if (!Array.isArray(v) || v.length > MAX_REFS || v.some((x) => typeof x !== 'string')) throw new Invalid(`invalid_${field}`, `${field} must be a list of at most ${MAX_REFS} people or agents`)
  const out: string[] = []
  for (const x of v as string[]) { const r = await resolve(x, field); if (r && !out.includes(r)) out.push(r) }
  return out
}
const ref = async (v: unknown, field: string, resolve: Resolve): Promise<string | null> => (v === null || v === '' ? null : (await resolve(str(v), field)) || null)

/** Org'da geçen `user:` referansları: bwt_ token'ında üye listesi yokken ad ve e-postayla çözmek için iam'dan yüklenir. */
export async function knownUserRefs(fb: FoldBase, me: string): Promise<string[]> {
  const q = (name: string) => fb.query<Row>(name, { limit: LIMIT }).then((r) => r.rows)
  const [items, units, projects, approvals] = await Promise.all([q('clave_work_items'), q('clave_units'), q('clave_projects'), q('clave_approvals')])
  const list = (v: unknown) => json<string[]>(v, [])
  const all = [
    me, ...items.flatMap((r) => [str(r.owner), str(r.reviewer)]), ...units.flatMap((u) => [str(u.lead), ...list(u.members)]),
    ...projects.flatMap((p) => [str(p.lead), str(p.reviewer), ...list(p.ask_targets), ...list(p.handoff_targets),
      ...Object.values(json<Record<string, string[] | null>>(p.approvers, {})).flatMap((x) => x ?? [])]),
    ...approvals.map((a) => str(a.assignee)),
  ]
  return [...new Set(all.filter(isUserRef))]
}

async function apply(cur: Settings, b: Record<string, unknown>, resolve: Resolve, now: number): Promise<Settings> {
  const next: Settings = { ...cur, approvers: { ...cur.approvers } }
  if ('lead' in b) next.lead = await ref(b.lead, 'lead', resolve)
  if ('reviewer' in b) next.reviewer = await ref(b.reviewer, 'reviewer', resolve)
  if ('askTargets' in b) next.askTargets = await refs(b.askTargets, 'askTargets', resolve)
  if ('handoffTargets' in b) next.handoffTargets = await refs(b.handoffTargets, 'handoffTargets', resolve)
  if ('approvers' in b) {
    const a = (b.approvers ?? { classA: null, classB: null }) as Record<string, unknown>
    if ('classA' in a) next.approvers.classA = await refs(a.classA, 'approvers', resolve)
    if ('classB' in a) next.approvers.classB = await refs(a.classB, 'approvers', resolve)
  }
  if ('freeze' in b) {
    if (b.freeze === null) next.freeze = null
    else {
      const f = b.freeze as Record<string, unknown>
      const on = f.on === true, until = f.until == null || f.until === '' ? null : Number(f.until)
      if (until !== null && (!Number.isInteger(until) || until <= now)) throw new Invalid('invalid_freeze', 'freeze.until must be a future time (epoch ms)')
      next.freeze = { on, reason: text(f.reason ?? '', 'reason', on ? 1 : 0, 200), until: on ? until : null }
    }
  }
  if ('capacity' in b) {
    if (b.capacity !== null && capacityOf(b.capacity) === null || Number(b.capacity) > 999) throw new Invalid('invalid_capacity', 'capacity must be a whole number from 1 to 999, or null')
    next.capacity = capacityOf(b.capacity)
  }
  if ('memory' in b) {
    if (b.memory === null) next.memory = null
    else {
      const m = b.memory as Record<string, unknown>
      if (!['members', 'agents', 'leads'].includes(str(m.write))) throw new Invalid('invalid_memory', 'memory.write must be members, agents or leads')
      next.memory = { write: str(m.write) as MemoryPolicy['write'], rulesNeedApproval: m.rulesNeedApproval !== false }
    }
  }
  return next
}

/** `GET/PUT /projects/:key/settings`. Önünde orgScoped. */
export function projectSettingsRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))
  const load = async (c: Context) => {
    const fb = fbOf(c), key = c.req.param('key') ?? ''
    const all = await readProjectSettings(fb)
    const p = all.get(key)
    if (!p) throw new Invalid('not_found', 'No such project', 404)
    return { fb, key, all, p }
  }
  // Owner/admin her alanı; etkin lead `lead` dışındakileri yazar.
  const editorOf = async (c: Context, all: ProjectSettings, key: string) => {
    if (EDITORS.has(c.get('orgRole'))) return 'admin' as const
    const me = await actorCtx(c), lead = effectiveSettings(all, key).lead
    return lead && [me.name, ...(me.aliases ?? [])].includes(lead) ? 'lead' as const : null
  }
  const out = (people: Resolver, s: Settings | Effective) => ({
    ...s,
    lead: s.lead && people.display(s.lead), reviewer: s.reviewer && people.display(s.reviewer),
    askTargets: s.askTargets && s.askTargets.map((r) => people.display(r)),
    handoffTargets: s.handoffTargets && s.handoffTargets.map((r) => people.display(r)),
    approvers: {
      classA: s.approvers.classA && s.approvers.classA.map((r) => people.display(r)),
      classB: s.approvers.classB && s.approvers.classB.map((r) => people.display(r)),
    },
  })

  app.get('/projects/:key/settings', async (c) => {
    const { key, all, p } = await load(c)
    const people = await c.get('people')()
    const eff = effectiveSettings(all, key), refsAll = [eff.lead, eff.reviewer, ...eff.askTargets, ...eff.handoffTargets, ...eff.approvers.classA, ...eff.approvers.classB]
    await people.ensure(refsAll.filter((r): r is string => !!r))
    const { from, ...effective } = eff
    return c.json({
      key, parent: p.parent, own: out(people, p.own), effective: { ...out(people, effective), frozen: isFrozen(eff.freeze) }, from,
      canEdit: (await editorOf(c, all, key)) !== null,
      subProjects: [...all.entries()].filter(([, x]) => x.parent === key && !x.archived).map(([k]) => k),
    })
  })

  app.put('/projects/:key/settings', async (c) => {
    const { fb, key, all, p } = await load(c)
    if (p.archived) throw new Invalid('archived', 'The project is archived', 409)
    const who = await editorOf(c, all, key)
    if (!who) throw new Invalid('forbidden', 'Only owners, admins and the project lead change project settings', 403)
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    if (who === 'lead' && 'lead' in b) throw new Invalid('forbidden', 'Only owners and admins change the project lead', 403)
    const people = await c.get('people')(), me = (await actorCtx(c)).name
    let known: string[] | null = null
    const resolve: Resolve = (t, f) => resolvePerson(people, t, f, async () => (known ??= await knownUserRefs(fb, me)))
    const next = await apply(p.own, b, resolve, Date.now())
    const stream = streamIds.project(key)
    await emit(fb, Project, stream, 'ProjectSettingsChanged', next, actorOf(c), await version(fb, stream))
    const fresh = await readProjectSettings(fb)
    const { from: _f, ...eff } = effectiveSettings(fresh, key)
    return c.json({ key, own: out(people, next), effective: { ...out(people, eff), frozen: isFrozen(eff.freeze) } })
  })

  return app
}

/** İşin project'inin etkin ayarları (project yoksa varsayılan). */
export async function itemSettings(fb: FoldBase, project: string): Promise<Effective> {
  if (!project) return { ...DEFAULTS }
  const { from: _f, ...eff } = effectiveSettings(await readProjectSettings(fb), project)
  return eff
}
