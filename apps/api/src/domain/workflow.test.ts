import { describe, expect, it } from 'vitest'
import { Denied } from './claim'
import { allowed, can, flowOf, require, statusTransition, type Actor, type FlowItem } from './workflow'

const item = (x: Partial<FlowItem> = {}): FlowItem =>
  ({ status: 'planned', agentState: null, owner: null, reviewer: null, lead: 'Ayşe K.', claimedBy: null, ...x })
const member: Actor = { role: 'member', kind: 'human', name: 'u1' }
const admin: Actor = { role: 'admin', kind: 'human', name: 'u2' }
const agent: Actor = { role: 'agent', kind: 'agent', name: 'a1' }
const held = item({ status: 'active', owner: 'a1', agentState: 'running', claimedBy: 'a1' })
const code = (f: () => unknown) => { try { f(); return null } catch (e) { return e instanceof Denied ? e.code : 'other' } }

describe('iş akışı tablosu (ADR-0010)', () => {
  it('akış durumu: agent durumu varsa o, done hariç', () => {
    expect(flowOf(item())).toBe('planned')
    expect(flowOf(held)).toBe('running')
    expect(flowOf(item({ status: 'done', agentState: 'done' }))).toBe('done')
    expect(flowOf(item({ status: 'planned', agentState: 'failed' }))).toBe('failed')
  })
  it('insan işi: üye başlatır ve geri planlar, iptal ve kapatma sahip/lider/yönetici; yeniden açma yalnız yönetici', () => {
    expect(allowed(member, item())).toEqual(['activate', 'comment'])
    expect(allowed(admin, item({ status: 'active' }))).toEqual(['plan', 'cancel', 'close', 'comment', 'add_evidence'])
    expect(allowed(agent, item({ status: 'active' }))).toEqual(['plan', 'cancel', 'claim', 'comment'])
    expect(can(member, item({ status: 'active' }), 'close')).toBe(false)
    expect(can({ ...member, name: 'Ayşe K.' }, item({ status: 'active' }), 'close')).toBe(true)
    expect(can(member, item({ status: 'done' }), 'reopen')).toBe(false)
    expect(allowed(admin, item({ status: 'cancelled' }))).toEqual(['reopen', 'comment'])
  })
  it('agent: claim açık işte, gerisi yalnız tutan agent; insan claim edemez', () => {
    expect(allowed(agent, item())).toEqual(['activate', 'cancel', 'claim', 'comment'])
    expect(allowed(agent, held)).toEqual(['progress', 'request_approval', 'ask', 'finish', 'comment', 'add_evidence'])
    expect(allowed({ ...agent, name: 'a2' }, held)).toEqual(['comment'])
    expect(code(() => require({ ...agent, name: 'a2' }, held, 'progress'))).toBe('not_holder')
    expect(can(member, item(), 'claim')).toBe(false)
  })
  it('bekleyen iş: tutan agent ilerleme notu yazar (#64), insan karar verir; agent karar veremez, bitiremez', () => {
    const waiting = { ...held, agentState: 'waiting_approval' }
    expect(can(agent, waiting, 'progress')).toBe(true)
    expect(code(() => require(agent, waiting, 'finish'))).toBe('waiting')
    expect(code(() => require({ ...agent, name: 'a2' }, waiting, 'progress'))).toBe('not_holder')
    expect(code(() => require(agent, { ...held, agentState: 'review' }, 'progress'))).toBe('waiting')
    expect(allowed(admin, waiting)).toEqual(['decide', 'release', 'comment', 'add_evidence'])
    expect(allowed(member, waiting)).toEqual(['comment'])                            // üye ama reviewer/lider değil
    expect(allowed({ ...member, aliases: ['Ayşe K.'] }, waiting)).toEqual(['decide', 'comment', 'add_evidence'])   // lider, eski ad yazımıyla
    expect(allowed(agent, waiting)).toEqual(['progress', 'comment', 'add_evidence'])   // tutan agent: not, kanıt ve yorum; istek/bitirme yok
    expect(code(() => require(agent, waiting, 'decide'))).toBe('forbidden')
    expect(allowed(admin, { ...held, agentState: 'waiting_input' })).toEqual(['answer', 'release', 'comment', 'add_evidence'])
    // Serbest bırakma (#273): yalnız owner/admin; lider karar verir ama işi agent'tan almaz; review'da yok.
    expect(can({ ...member, aliases: ['Ayşe K.'] }, waiting, 'release')).toBe(false)
    expect(can(agent, waiting, 'release')).toBe(false)
    expect(can(admin, { ...held, agentState: 'review' }, 'release')).toBe(false)
    expect(can(admin, held, 'release')).toBe(false)
    expect(allowed({ ...member, name: 'u9' }, { ...held, agentState: 'review', reviewer: 'u9' })).toEqual(['review', 'comment', 'add_evidence'])
  })
  it('yorum her durumda ve yazabilen herkesten; kanıt açık işe, işle ilişkisi olandan (faz 4)', () => {
    expect(can(member, item({ status: 'done' }), 'comment')).toBe(true)
    expect(can({ role: 'viewer', kind: 'human', name: 'v' }, item(), 'comment')).toBe(false)
    expect(code(() => require(member, item({ status: 'done' }), 'add_evidence'))).toBe('closed')
    expect(can(member, held, 'add_evidence')).toBe(false)
    expect(can({ ...member, name: 'u9' }, { ...held, reviewer: 'u9' }, 'add_evidence')).toBe(true)
    expect(can({ ...agent, name: 'a2' }, held, 'add_evidence')).toBe(false)
    expect(can(agent, { ...held, agentState: 'review' }, 'add_evidence')).toBe(true)   // sahibi agent, review beklerken de
  })
  it('kapalı iş: closed; durum değişikliği geçişe çevrilir', () => {
    expect(code(() => require(agent, item({ status: 'done' }), 'claim'))).toBe('closed')
    expect(statusTransition(item(), 'active')).toBe('activate')
    expect(statusTransition(item({ status: 'active' }), 'done')).toBe('close')
    expect(statusTransition(item({ status: 'done' }), 'active')).toBe('reopen')
    expect(statusTransition(item(), 'planned')).toBeNull()
  })
})
