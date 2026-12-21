import { describe, expect, it } from 'vitest'
import { mayMeasureGoal } from './goal-measure'

describe('mayMeasureGoal (ADR-0016)', () => {
  it('sahip ve yönetici her hedefi ölçer', () => {
    expect(mayMeasureGoal({ setup: true, unit: '' })).toBe(true)
  })
  it('sahip birimi olmayan hedefi başkası ölçemez', () => {
    expect(mayMeasureGoal({ setup: false, unit: '', agentUnit: '' })).toBe(false)
    expect(mayMeasureGoal({ setup: false, unit: '', lead: '', names: [''] })).toBe(false)
  })
  it('agent: yalnız hedefin sahip biriminde kayıtlıysa', () => {
    expect(mayMeasureGoal({ setup: false, unit: 'software', agentUnit: 'software' })).toBe(true)
    expect(mayMeasureGoal({ setup: false, unit: 'software', agentUnit: 'sales' })).toBe(false)
    expect(mayMeasureGoal({ setup: false, unit: 'software', agentUnit: null })).toBe(false)
  })
  it('kişi: yalnız sahip birimin lideri (adlarından biriyle)', () => {
    expect(mayMeasureGoal({ setup: false, unit: 'software', lead: 'user:1', names: ['user:1', 'Ayşe K.'] })).toBe(true)
    expect(mayMeasureGoal({ setup: false, unit: 'software', lead: 'Ayşe K.', names: ['user:1', 'Ayşe K.'] })).toBe(true)
    expect(mayMeasureGoal({ setup: false, unit: 'software', lead: 'Can T.', names: ['user:1', 'Ayşe K.'] })).toBe(false)
    expect(mayMeasureGoal({ setup: false, unit: 'software', lead: '', names: ['user:1'] })).toBe(false)
  })
})
