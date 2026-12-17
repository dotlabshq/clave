import { describe, it, expect } from 'vitest'
import { apply, Invalid, type ItemState } from './state-machine'

const base: ItemState = { status: 'planned', agentState: null, owner: null, reviewer: null, ownerKind: null }

describe('state machine', () => {
  it('assign to agent sets reviewer = lead', () => {
    const { next } = apply(base, { kind: 'assign', owner: 'UI-Agent', ownerKind: 'agent', lead: 'Elena R.' })
    expect(next.reviewer).toBe('Elena R.'); expect(next.agentState).toBe('claimed')
  })
  it('reject returns item to reviewer', () => {
    let s = apply(base, { kind: 'assign', owner: 'Ledger-Agent', ownerKind: 'agent', lead: 'Aisha B.' }).next
    s = apply(s, { kind: 'claim', agent: 'Ledger-Agent' }).next
    s = apply(s, { kind: 'escalate', cls: 'A' }).next
    const r = apply(s, { kind: 'decide', decision: 'reject' })
    expect(r.next.owner).toBe('Aisha B.'); expect(r.next.status).toBe('planned')
    expect(r.events).toEqual(['approval:Decided', 'ReturnedToHuman', 'run:Finished'])
  })
  it('cannot decide without pending approval', () => {
    expect(() => apply(base, { kind: 'decide', decision: 'ok' })).toThrow(Invalid)
  })
})
