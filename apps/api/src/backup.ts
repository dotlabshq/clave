// Org yedeği (ADR-0009): org tenant'ının olay günlüğü, olduğu gibi. Geri yükleme yalnız olaysız org'a,
// olayları aynı sırayla ve yeni olay id'leriyle ekler (foldbase'te olay id'si tenant'lar arasında tekil).
//
// Read model'ler dosyada yok: fold'lar zamanı payload'dan alır (`at`, `leaseUntil`), geri yüklenen org'da aynı
// satırlar kurulur. Değişen tek şey sıra numaraları: özetlerin `inputs_seq`'i yeni karşılığına çevrilir.
// Kişiler, üyelikler ve token'lar (org-service, iam) yedeğe girmez.
import { Hono, type Context } from 'hono'
import { FoldBaseError, uuidv7, type FoldBase, type NewEvent, type StoredEvent } from '@baseworks/foldbase'
import { Agent, Approval, Batch, Calendar, Counter, Goal, Heartbeat, Label, Line, Link, Loop, Memory, Person, Project, Run, Session, Summary, Unit, WorkItem } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { actorOf } from './principal'
import { Invalid } from './setup'

export const FORMAT = 'clave-backup'
export const VERSION = 1
const PAGE = 10_000 // foldbase readAll üst sınırı
const EDITORS = new Set(['owner', 'admin'])

export type Backup = {
  format: typeof FORMAT; version: typeof VERSION
  org: { id: string; slug: string; name: string }
  takenAt: string; takenBy: string; lastSeq: number
  events: StoredEvent[]
}

// Olay türü → aggregate'ının stream tipi ve payload şeması. Olay adları aggregate'lar arasında tekil (events.ts).
const KNOWN = new Map<string, { streamType: string; schema: { safeParse(v: unknown): { success: boolean } } }>()
for (const cat of [Calendar, Unit, Line, Project, Label, Goal, Agent, WorkItem, Approval, Run, Heartbeat, Loop, Summary, Counter, Batch, Link, Person, Memory, Session]) {
  for (const [type, schema] of Object.entries(cat.schemas)) KNOWN.set(type, { streamType: cat.streamType!, schema })
}
// inputs_seq taşıyan olaylar: yeni tenant'ın sıra numarasına çevrilir.
const SEQ_REFS = new Set(['SummaryWritten', 'SnapshotTaken'])

/** Tenant'ın bütün olayları, global sırayla. */
export async function readLog(fb: FoldBase): Promise<StoredEvent[]> {
  const out: StoredEvent[] = []
  for (let from = 0; ;) {
    const page = await fb.readAll({ fromGlobalSeq: from, limit: PAGE })
    out.push(...page)
    if (page.length < PAGE) return out
    from = page[page.length - 1]!.globalSeq
  }
}

export async function takeBackup(fb: FoldBase, org: Backup['org'], takenBy: string, now = Date.now()): Promise<Backup> {
  const events = await readLog(fb)
  return {
    format: FORMAT, version: VERSION, org, takenAt: new Date(now).toISOString(), takenBy,
    lastSeq: events.at(-1)?.globalSeq ?? 0, events,
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const isInt = (v: unknown): v is number => Number.isInteger(v)

/** Dosyayı yazmadan önce baştan sona kontrol eder; ilk hatada `invalid_backup` (yeri mesajda). */
export function validateBackup(v: unknown): Backup {
  const bad = (msg: string): never => { throw new Invalid('invalid_backup', msg) }
  if (!isObj(v) || v.format !== FORMAT) bad('not a clave backup (format)')
  const b = v as Record<string, unknown>
  if (b.version !== VERSION) bad(`backup version ${String(b.version)}; supported ${VERSION}`)
  if (!isObj(b.org) || !isStr(b.org.id)) bad('org bilgisi eksik')
  if (!Array.isArray(b.events)) bad('no event list')
  const versions = new Map<string, number>(), ids = new Set<string>()
  let seq = 0
  ;(b.events as unknown[]).forEach((e, i) => {
    const at = `${i + 1}. olay`
    if (!isObj(e) || !isStr(e.id) || !isStr(e.streamId) || !isStr(e.type) || !isStr(e.actor)) bad(`${at}: id, streamId, type ya da actor eksik`)
    const ev = e as Record<string, unknown> & { id: string; streamId: string; type: string }
    const known = KNOWN.get(ev.type)
    if (!known) bad(`${at}: unknown event type ${ev.type}`)
    if (ev.streamType && ev.streamType !== known!.streamType) bad(`${at}: ${ev.type} must be in a ${known!.streamType} stream`)
    if (!isObj(ev.payload) || !known!.schema.safeParse(ev.payload).success) bad(`${at}: invalid ${ev.type} payload`)
    if (!isInt(ev.globalSeq) || ev.globalSeq <= seq) bad(`${at}: sequence number does not increase`)
    seq = ev.globalSeq as number
    const want = (versions.get(ev.streamId) ?? 0) + 1
    if (ev.version !== want) bad(`${at}: ${ev.streamId} version ${String(ev.version)}, expected ${want}`)
    versions.set(ev.streamId, want)
    if (ids.has(ev.id)) bad(`${at}: olay id'si tekrar ediyor`)
    ids.add(ev.id)
    if (!isInt(ev.recordedAt)) bad(`${at}: recordedAt eksik`)
  })
  return v as Backup
}

/** Eski sıra numarası (≤ n olan en büyük kaynak olay) → yeni tenant'taki karşılığı; hiç yoksa 0. */
function seqMapper(oldSeqs: number[], newSeqs: number[]) {
  return (n: number) => {
    let lo = 0, hi = oldSeqs.length - 1, hit = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (oldSeqs[mid]! <= n) { hit = mid; lo = mid + 1 } else hi = mid - 1
    }
    return hit < 0 ? 0 : newSeqs[hit]!
  }
}

/** Ekleme yarıda kalırsa: kaç olay yazıldı, hangisinde durdu. */
export class RestoreFailed extends Error {
  constructor(readonly written: number, readonly total: number, readonly cause: unknown) {
    super(`wrote ${written} of ${total} events, stopped at event ${written + 1}`)
  }
}

/** Doğrulanmış yedeği olaysız tenant'a ekler; yazılan olay sayısını döner. */
export async function restoreBackup(fb: FoldBase, backup: Backup): Promise<number> {
  if ((await fb.readAll({ limit: 1 })).length > 0) throw new Invalid('org_not_empty', 'Restore only works into an empty org', 409)
  const events = backup.events
  const newId = new Map(events.map((e) => [e.id, uuidv7()]))
  const oldSeqs = events.map((e) => e.globalSeq), newSeqs: number[] = []
  const remapSeq = seqMapper(oldSeqs, newSeqs)
  const ref = (id: string | undefined) => (id ? newId.get(id) ?? id : undefined)

  for (let i = 0; i < events.length;) {
    let j = i
    while (j < events.length && events[j]!.streamId === events[i]!.streamId) j++
    const batch: NewEvent[] = events.slice(i, j).map((e) => ({
      id: newId.get(e.id)!,
      type: e.type, streamId: e.streamId, actor: e.actor,
      // inputs_seq'in işaret ettiği olaylar bu olaydan önce yazıldı: karşılıkları newSeqs'te.
      payload: SEQ_REFS.has(e.type) ? { ...e.payload, inputs_seq: remapSeq(Number(e.payload.inputs_seq)) } : e.payload,
      ...(e.causationId ? { causationId: ref(e.causationId) } : {}),
      ...(e.correlationId ? { correlationId: ref(e.correlationId) } : {}),
      metadata: {
        ...e.metadata,
        recordedAt: e.metadata?.recordedAt ?? e.recordedAt,
        restoredFrom: { org: backup.org.id, id: e.id, seq: e.globalSeq },
      },
    }))
    const first = events[i]!
    try {
      const r = await fb.append(first.streamId, first.version - 1, batch, { streamType: KNOWN.get(first.type)!.streamType })
      newSeqs.push(...r.events.map((s) => s.globalSeq))
    } catch (e) {
      throw new RestoreFailed(i, events.length, e)
    }
    i = j
  }
  return events.length
}

const forbidden = (c: Context) => c.json({ error: 'forbidden', message: 'Only owners and admins can back up and restore' }, 403)

/**
 * `GET /backup`, `POST /restore`. Önlerinde orgScoped olmalı. `orgInfo` org'un adını ve kısa adını verir
 * (dosya adı ve yedeğin `org` alanı için).
 */
export function backupRoutes(fbSource: FoldBaseSource, orgInfo: (c: Context) => Promise<Backup['org']>) {
  const app = new Hono()

  app.get('/backup', async (c) => {
    if (!EDITORS.has(c.get('orgRole'))) return forbidden(c)
    const org = await orgInfo(c)
    const b = await takeBackup(fbSource(c.get('orgId')), org, actorOf(c))
    const file = `clave-${org.slug}-${b.takenAt.slice(0, 10)}.json`
    return c.json(b, 200, { 'content-disposition': `attachment; filename="${file}"` })
  })

  app.post('/restore', async (c) => {
    if (!EDITORS.has(c.get('orgRole'))) return forbidden(c)
    const backup = validateBackup(await c.req.json().catch(() => null))
    try {
      const events = await restoreBackup(fbSource(c.get('orgId')), backup)
      return c.json({ events, from: backup.org }, 201)
    } catch (e) {
      if (!(e instanceof RestoreFailed)) throw e
      console.error(`clave-api: restore ${c.get('orgId')}: ${e.message}`, e.cause)
      const status = e.cause instanceof FoldBaseError ? e.cause.status : 0
      return c.json({ error: 'restore_failed', message: `${e.message}; try again into a new empty org`, written: e.written, total: e.total, status }, 502)
    }
  })

  return app
}
