import { describe, expect, it } from 'vitest'
import { goalProgress } from './goal-progress'

const g = { slug: 'g1', fiscal_year: '2026' }
const wi = (status: string, goal = 'g1', fiscal_year = '2026') => ({ goal, fiscal_year, status })

describe('goalProgress', () => {
  it('bağlı iş yoksa ve rapor yoksa 0', () => {
    expect(goalProgress(g, [])).toBe(0)
  })
  it('biten / iptal olmayan oranı, yuvarlanmış', () => {
    expect(goalProgress(g, [wi('done'), wi('done'), wi('active')])).toBe(67)
  })
  it('iptal işler sayılmaz; başka hedef ve yıl sayılmaz', () => {
    expect(goalProgress(g, [wi('done'), wi('cancelled'), wi('planned', 'g2'), wi('planned', 'g1', '2025')])).toBe(100)
  })
  it('açık rapor (GoalProgressReported) türetmeyi ezer', () => {
    expect(goalProgress({ ...g, progress: 40 }, [wi('done')])).toBe(40)
    expect(goalProgress({ ...g, progress: 0 }, [wi('done')])).toBe(0)
  })
  it('NULL rapor türetmeye düşer', () => {
    expect(goalProgress({ ...g, progress: null }, [wi('done'), wi('planned')])).toBe(50)
  })
})

describe('goalProgress: sayısal ölçü (ADR-0016)', () => {
  const m = { ...g, measure: JSON.stringify({ unit: 'accounts', start: 0, target: 30 }) }
  it('ölçüm varsa ondan; rapor ve işler ezilir', () => {
    expect(goalProgress({ ...m, measured_value: 12, progress: 90 }, [wi('done')])).toBe(40)
  })
  it('0–100 arasına kırpılır', () => {
    expect(goalProgress({ ...m, measured_value: 45 }, [])).toBe(100)
    expect(goalProgress({ ...m, measured_value: -3 }, [])).toBe(0)
  })
  it('azalan hedef: target < start', () => {
    const down = { ...g, measure: { unit: 'ms', start: 800, target: 300 } }
    expect(goalProgress({ ...down, measured_value: 500 }, [])).toBe(60)
  })
  it('ölçüsü olup ölçümü olmayan hedef işlerden türer', () => {
    expect(goalProgress(m, [wi('done'), wi('planned')])).toBe(50)
  })
  it('bozuk ölçü yok sayılır', () => {
    expect(goalProgress({ ...g, measure: '{"start":5,"target":5}', measured_value: 5 }, [wi('done')])).toBe(100)
    expect(goalProgress({ ...g, measure: 'x', measured_value: 5, progress: 20 }, [])).toBe(20)
  })
})
