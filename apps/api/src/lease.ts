// Lease'in yazı tarafı (ADR-0007, #64): claim ve run olaylarını yazar, süresi dolan lease'leri düşürür, lapse eden kendi
// işini agent'ın sonraki adımında sessizce yeniden alır. Kurallar domain/claim.ts'te; burada I/O var, kural yok.
// Zamanlayıcı yok (Flect F7): süresi dolan lease'ler işleri okuyan isteklerde düşürülür (expireLeases).
import { FoldBaseError, type FoldBase } from '@baseworks/foldbase'
import { Run, WorkItem, streamIds } from '@clave/schema'
import { LEASE, leaseExpired, leaseMs, planClaim, planReclaim, type ClaimRow } from './domain/claim'
import { Invalid, emit, str, text, version } from './setup'

const LIMIT = 10_000
export const SYSTEM = 'system:lease'
export type Row = Record<string, unknown> & { id: string }

/** İsteğe bağlı `via` etiketi (adımın geldiği yüz): boş → yok. */
export function viaOf(b: Record<string, unknown>): { via?: string } {
  const via = text(b.via ?? '', 'via', 0, 60)
  return via ? { via } : {}
}

export const claimRow = (r: Row): ClaimRow => ({
  status: str(r.status), owner: str(r.owner), agentState: str(r.agent_state) || null, claimedBy: str(r.claimed_by) || null,
  leaseUntil: r.lease_until == null ? null : Number(r.lease_until), reviewer: str(r.reviewer) || null,
})
/** Lease'i tutan MCP oturumu (#174), varsa. */
export const claimSessionOf = (r: Row) => str(r.claim_session) || null

/** Bir iş stream'inin olaylarını sırayla yazar; ilki okunan sürümle (yarışı foldbase yakalar). */
export async function write(fb: FoldBase, stream: string, from: number, actor: string, events: Array<[string, unknown]>) {
  let v = from
  for (const [type, payload] of events) await emit(fb, WorkItem, stream, type as never, payload, actor, v++)
}
export const runEvent = async (fb: FoldBase, run: string, type: 'RunStarted' | 'RunCheckpoint' | 'RunFinished', payload: unknown, actor: string) =>
  emit(fb, Run, run, type, payload, actor, await version(fb, run))

export async function expire(fb: FoldBase, r: Row, v: number) {
  await write(fb, r.id, v, SYSTEM, [['WorkItemLeaseExpired', { agent: str(r.claimed_by), runId: str(r.run_id) }]])
  if (str(r.run_id)) await runEvent(fb, str(r.run_id), 'RunFinished', { result: 'failed', artifacts: [], cost: 0 }, SYSTEM)
}

/** Süresi dolmuş lease'leri düşürür; eşzamanlı başka bir düşürme 409 alırsa yok sayılır. Düşen iş sayısını döner. */
export async function expireLeases(fb: FoldBase, now = Date.now()): Promise<number> {
  const rows = (await fb.query<Row>('clave_work_items', { limit: LIMIT })).rows
  let n = 0
  for (const r of rows.filter((x) => leaseExpired(claimRow(x), now))) {
    try { await expire(fb, r, await version(fb, r.id)); n++ } catch (e) {
      if (!(e instanceof Invalid && e.status === 409) && !(e instanceof FoldBaseError && e.status === 409)) throw e
    }
  }
  return n
}

/**
 * Claim olayları: (gerekirse) düşmüş lease, WorkItemClaimed, sahipsizse atama, planlanmışsa active; run açılır.
 * Yazılan iş olayı sayısını döner (sürüm ilerletmek için). `via`: {via?: string}.
 */
export async function writeClaim(
  fb: FoldBase, row: Row, v: number, actor: string, agent: string, plan: ReturnType<typeof planClaim>, leaseUntil: number,
  via: Record<string, unknown>, auto = false, session?: string,
) {
  if (plan.expireFirst) { await expire(fb, row, v); v++ }
  const runId = streamIds.run()
  const events: Array<[string, unknown]> = [
    ['WorkItemClaimed', { agent, runId, leaseUntil, ...via, ...(auto ? { auto: true } : {}), ...(session ? { session } : {}) }],
    ...(plan.assign ? [['WorkItemAssigned', { owner: agent, ownerKind: 'agent', reviewer: claimRow(row).reviewer }] as [string, unknown]] : []),
    ...(plan.activate ? [['WorkItemStatusChanged', { status: 'active' }] as [string, unknown]] : []),
  ]
  await write(fb, row.id, v, actor, events)
  await runEvent(fb, runId, 'RunStarted', { item: row.id, agent, tools: [] }, actor)
  return { runId, written: events.length + (plan.expireFirst ? 1 : 0) }
}

/**
 * Sessiz yeniden claim (#64): agent işi tutuyorsa dokunmaz; kendi işinin lease'i lapse etmişse varsayılan lease'le yeniden
 * alır (günlükte "lease dolmuştu, yeniden claim aldı") ve güncel satır + sürümü döner. Başka durumlar Denied (eskisi gibi).
 */
export async function ensureHeld(fb: FoldBase, row: Row, v: number, actor: string, agent: string, via: Record<string, unknown>, now: number, session?: string) {
  const plan = planReclaim(claimRow(row), agent, now)
  if (!plan) return { row, v, reclaimed: false }
  const leaseUntil = now + leaseMs(LEASE.defaultSec)
  const { runId, written } = await writeClaim(fb, row, v, actor, agent, plan, leaseUntil, via, true, session)
  const next: Row = { ...row, run_id: runId, claimed_by: agent, agent_state: 'claimed', lease_until: leaseUntil, owner: agent, owner_kind: 'agent', status: 'active', claim_session: session ?? null }
  return { row: next, v: v + written, reclaimed: true }
}
