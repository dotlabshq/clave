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
