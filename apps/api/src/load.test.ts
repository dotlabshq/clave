import { describe, expect, it } from 'vitest'
import { agentLoad, capacityOf, inWork, projectLoad } from './load'

const P = '2026/Q4'
const wi = (o: Record<string, unknown> = {}) => ({ status: 'active', period: P, project: 'api', agent_state: null, ...o })
const noParent = () => null

describe('load (ADR-0016)', () => {
  it('yürüyen iş: active, bu dönem, insan beklemiyor', () => {
    expect(inWork(wi(), P)).toBe(true)
    expect(inWork(wi({ agent_state: 'running' }), P)).toBe(true)
    expect(inWork(wi({ agent_state: 'waiting_approval' }), P)).toBe(false)
    expect(inWork(wi({ agent_state: 'review' }), P)).toBe(false)
    expect(inWork(wi({ status: 'planned' }), P)).toBe(false)
    expect(inWork(wi({ period: '2026/Q3' }), P)).toBe(false)
  })
  it('kapasite yoksa yük yok', () => {
    expect(capacityOf(null)).toBeNull()
    expect(capacityOf(0)).toBeNull()
    expect(capacityOf(2.5)).toBeNull()
    expect(projectLoad('api', null, [wi()], P, noParent)).toBeNull()
  })
  it('project yükü sub-project işlerini sayar; aşım kırpılmaz', () => {
    const items = [wi(), wi({ project: 'api-docs' }), wi({ project: 'web' }), wi({ status: 'done' })]
    const parentOf = (p: string) => (p === 'api-docs' ? 'api' : null)
    expect(projectLoad('api', 1, items, P, parentOf)).toEqual({ used: 2, capacity: 1 })
    expect(projectLoad('api-docs', 3, items, P, parentOf)).toEqual({ used: 1, capacity: 3 })
  })
  it('agent yükü: sahibi olduğu ve tuttuğu işler, project ayırmadan', () => {
    const items = [
      wi({ owner: 'software@ada', owner_kind: 'agent' }), wi({ project: 'web', owner: 'user:1', owner_kind: 'human', claimed_by: 'software@ada', agent_state: 'running' }),
      wi({ owner: 'software@ada', owner_kind: 'agent', agent_state: 'waiting_input' }), wi({ owner: 'other@ada', owner_kind: 'agent' }),
    ]
    expect(agentLoad('software@ada', 4, items, P)).toEqual({ used: 2, capacity: 4 })
  })
})
