import { describe, it, expect } from 'vitest'
import { Denied, leaseExpired, leaseMs, planClaim, planFinish, planReclaim, requireHolder, requireReview, type ClaimRow } from './claim'

const now = 1_000_000
const free: ClaimRow = { status: 'planned', owner: '', agentState: null, claimedBy: null, leaseUntil: null, reviewer: null }
const held: ClaimRow = { ...free, status: 'active', owner: 'a1', agentState: 'running', claimedBy: 'a1', leaseUntil: now + 1 }
const code = (f: () => unknown) => { try { f(); return null } catch (e) { return e instanceof Denied ? e.code : 'other' } }

describe('claim (ADR-0007)', () => {
  it('sahipsiz iş: atanır ve active olur; kendi işi atama istemez', () => {
    expect(planClaim(free, 'a1', now)).toEqual({ expireFirst: false, assign: true, activate: true })
    expect(planClaim({ ...free, owner: 'a1', status: 'active' }, 'a1', now)).toEqual({ expireFirst: false, assign: false, activate: false })
  })
  it('başkasının işi, kapalı iş, süren lease, review alınamaz', () => {
    expect(code(() => planClaim({ ...free, owner: 'Ada' }, 'a1', now))).toBe('owned')
    expect(code(() => planClaim({ ...free, status: 'done' }, 'a1', now))).toBe('closed')
    expect(code(() => planClaim(held, 'a2', now))).toBe('owned')
    expect(code(() => planClaim({ ...held, owner: '' }, 'a2', now))).toBe('claimed')
    expect(code(() => planClaim({ ...held, agentState: 'review' }, 'a1', now))).toBe('busy')
  })
  it('süresi dolan lease önce düşer, sonra yeniden alınır; null lease düşmez', () => {
    const stale = { ...held, leaseUntil: now }
    expect(leaseExpired(stale, now)).toBe(true)
    expect(planClaim(stale, 'a1', now)).toMatchObject({ expireFirst: true, assign: false })
    expect(leaseExpired({ ...held, leaseUntil: null }, now)).toBe(false)
    expect(leaseExpired({ ...held, agentState: 'review', leaseUntil: 0 }, now)).toBe(false)
  })
  it('heartbeat ve bitirme yalnız işi alan agent, lease geçerliyken; beklerken claim yeter, lease işlemez (#64)', () => {
    expect(code(() => requireHolder(held, 'a1', now))).toBeNull()
    expect(code(() => requireHolder(held, 'a2', now))).toBe('not_holder')
    expect(code(() => requireHolder({ ...held, leaseUntil: now }, 'a1', now))).toBe('lease_expired')
    expect(code(() => requireHolder({ ...held, agentState: 'waiting_approval', leaseUntil: 0 }, 'a1', now))).toBeNull()
    expect(code(() => requireHolder({ ...held, agentState: 'waiting_input', leaseUntil: 0 }, 'a1', now))).toBeNull()
    expect(code(() => requireHolder({ ...held, agentState: 'waiting_approval' }, 'a2', now))).toBe('not_holder')
    expect(code(() => requireHolder({ ...held, agentState: 'review' }, 'a1', now))).toBe('not_holder')
  })
  it('sessiz yeniden claim (#64): lease dolmuş ya da düşmüş kendi iş yeniden alınır; başkasının, bekleyen, hiç alınmamış iş değil', () => {
    expect(planReclaim(held, 'a1', now)).toBeNull()                                                    // tutuyor: dokunma
    expect(planReclaim({ ...held, leaseUntil: now }, 'a1', now)).toEqual({ expireFirst: true, assign: false, activate: false })   // dolmuş, düşmemiş
    expect(planReclaim({ ...held, agentState: null, claimedBy: null, leaseUntil: null }, 'a1', now)).toEqual({ expireFirst: false, assign: false, activate: false })  // düşmüş
    expect(code(() => planReclaim(held, 'a2', now))).toBe('not_holder')                                 // başkasında
    expect(code(() => planReclaim({ ...held, agentState: null, claimedBy: null, owner: 'a2' }, 'a1', now))).toBe('not_holder')   // başkasına atanmış
    expect(code(() => planReclaim(free, 'a1', now))).toBe('not_holder')                                 // sahipsiz: claim_item ister
    expect(code(() => planReclaim({ ...held, agentState: 'review' }, 'a1', now))).toBe('not_holder')    // review bekliyor
    expect(code(() => planReclaim({ ...held, agentState: null, claimedBy: null, status: 'done' }, 'a1', now))).toBe('closed')
  })
  it('bitirme: reviewer yoksa lider; review sonucu doğrulanır', () => {
    expect(planFinish(held, 'done', 'Ayşe')).toEqual({ result: 'done', reviewer: 'Ayşe' })
    expect(planFinish({ ...held, reviewer: 'Can' }, 'failed', 'Ayşe')).toEqual({ result: 'failed', reviewer: 'Can' })
    expect(code(() => planFinish(held, 'ok', 'Ayşe'))).toBe('invalid_result')
    expect(code(() => planFinish(held, 'done', ''))).toBe('no_reviewer')
    expect(code(() => requireReview(held, 'accept'))).toBe('not_in_review')
    expect(requireReview({ ...held, agentState: 'review' }, 'back')).toBe('back')
  })
  it('lease süresi 1 sn–1 sa, varsayılan 15 dk', () => {
    expect(leaseMs(undefined)).toBe(900_000)
    expect(leaseMs(30)).toBe(30_000)
    expect(code(() => leaseMs(0))).toBe('invalid_lease')
    expect(code(() => leaseMs(3601))).toBe('invalid_lease')
  })
})
