// Claim, lease ve bitirme kuralları (ADR-0007). Saf fonksiyonlar: read model satırı + zaman → karar ya da red.
// Olayları yazan ve sürüm yarışını foldbase'e bırakan katman src/claims.ts.

export interface ClaimRow {
  status: string; owner: string; agentState: string | null; claimedBy: string | null; leaseUntil: number | null
  reviewer: string | null
}

export class Denied extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

export const LEASE = { defaultSec: 15 * 60, minSec: 1, maxSec: 60 * 60 }
const LEASED = new Set(['claimed', 'running'])
// İnsan beklenen durumlar (ADR-0010): claim korunur, lease işlemez; tutan agent ilerleme notu ve kanıt yazabilir (#64).
const WAITING = new Set(['waiting_approval', 'waiting_input'])
export const isWaiting = (r: Pick<ClaimRow, 'agentState'>) => WAITING.has(r.agentState ?? '')

/** Lease süresi yalnız claimed/running'de işler; null lease (eski olaylar) düşmez. */
export const leaseExpired = (r: ClaimRow, now: number) =>
  LEASED.has(r.agentState ?? '') && r.leaseUntil != null && r.leaseUntil <= now

export function leaseMs(sec: unknown): number {
  if (sec === undefined || sec === null || sec === '') return LEASE.defaultSec * 1000
  const n = Number(sec)
  if (!Number.isInteger(n) || n < LEASE.minSec || n > LEASE.maxSec) {
    throw new Denied('invalid_lease', `lease_sec must be an integer between ${LEASE.minSec} and ${LEASE.maxSec}`)
  }
  return n * 1000
}

/** Claim: kapalı iş, başkasına atanmış iş, süren lease ve review/onay bekleyen iş alınamaz. */
export function planClaim(r: ClaimRow, agent: string, now: number) {
  if (r.status === 'done' || r.status === 'cancelled') throw new Denied('closed', 'The item is closed')
  if (r.owner && r.owner !== agent) throw new Denied('owned', `The item is assigned to someone else: ${r.owner}`)
  const expired = leaseExpired(r, now)
  if (LEASED.has(r.agentState ?? '') && !expired) {
    throw new Denied('claimed', r.claimedBy === agent ? 'You already hold this item' : 'Another agent holds this item')
  }
  if (r.agentState === 'review' || r.agentState === 'waiting_approval') throw new Denied('busy', 'The item is waiting for review or approval')
  return { expireFirst: expired, assign: !r.owner, activate: r.status === 'planned' }
}

/** Heartbeat ve bitirme yalnız işi alan agent'tan, lease geçerliyken; beklerken (waiting_*) lease'e bakılmaz, claim yeter. */
export function requireHolder(r: ClaimRow, agent: string, now: number) {
  const held = LEASED.has(r.agentState ?? '') || isWaiting(r)
  if (!held || r.claimedBy !== agent) throw new Denied('not_holder', 'You don\'t hold this item: claim it first')
  if (leaseExpired(r, now)) throw new Denied('lease_expired', 'Your lease expired: claim the item again')
}

/**
 * Sessiz yeniden claim (#64): lease'i dolmuş (henüz düşmemiş ya da düşmüş) kendi işinde aynı agent'ın sonraki adımı
 * claim_item'sız sürer. Yalnız işin sahibi agent için; başkasının, başkasındaki ya da bekleyen iş eskisi gibi reddedilir.
 * null → zaten tutuyor; plan → önce (gerekirse) düşür, sonra WorkItemClaimed {auto} yaz.
 */
export function planReclaim(r: ClaimRow, agent: string, now: number): ReturnType<typeof planClaim> | null {
  try { requireHolder(r, agent, now); return null } catch (e) {
    if (!(e instanceof Denied)) throw e
    const lapsed = r.agentState == null || (LEASED.has(r.agentState) && r.claimedBy === agent && leaseExpired(r, now))
    if (r.owner !== agent || !lapsed) throw e
    return planClaim(r, agent, now)
  }
}

/** done → review (reviewer, yoksa birim lideri); failed → insana döner. */
export function planFinish(r: ClaimRow, result: unknown, lead: string) {
  if (result !== 'done' && result !== 'failed') throw new Denied('invalid_result', 'result must be done or failed')
  const reviewer = r.reviewer || lead
  if (!reviewer) throw new Denied('no_reviewer', 'The item has no reviewer and its unit has no lead')
  return { result, reviewer } as const
}

export function requireReview(r: ClaimRow, result: unknown) {
  if (r.agentState !== 'review') throw new Denied('not_in_review', 'The item is not waiting for review')
  if (result !== 'accept' && result !== 'back') throw new Denied('invalid_result', 'result must be accept or back')
  return result as 'accept' | 'back'
}
