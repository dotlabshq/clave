import { describe, expect, it } from 'vitest'
import { defaultPeriods, periodAt, periodExists, validatePeriods, type Calendars } from './calendar'

// Nisan'da başlayan mali yıl, yarıyıllı: FY2026 = 2026-04-01 … 2027-04-01.
const aprilHalves: Calendars = {
  '2026': [
    { key: 'H1', label: '1. yarı', start: '2026-04-01', end: '2026-10-01' },
    { key: 'H2', label: '2. yarı', start: '2026-10-01', end: '2027-04-01' },
  ],
}

describe('varsayılan takvim', () => {
  it('takvim yılı Q1–Q4, kesintisiz', () => {
    const p = defaultPeriods('2026')
    expect(p.map((x) => x.key)).toEqual(['Q1', 'Q2', 'Q3', 'Q4'])
    expect(p[0]!.start).toBe('2026-01-01')
    expect(p[3]!.end).toBe('2027-01-01')
    expect(validatePeriods(p)).toEqual([])
  })

  it('prototipin ay/3 hesabıyla aynı sonucu verir', () => {
    expect(periodAt('2026-10-23', {})).toEqual({ fy: '2026', period: expect.objectContaining({ key: 'Q4' }) })
    expect(periodAt('2026-03-31', {})?.period.key).toBe('Q1')
    expect(periodAt('2026-04-01', {})?.period.key).toBe('Q2')
  })
})

describe('özel takvim', () => {
  it('mali yıl takvim yılından kayar', () => {
    expect(periodAt('2027-02-10', aprilHalves)).toEqual({ fy: '2026', period: expect.objectContaining({ key: 'H2' }) })
    expect(periodAt('2026-05-01', aprilHalves)?.period.key).toBe('H1')
    // Tanımlı aralığın öncesi varsayılana düşer.
    expect(periodAt('2026-02-01', aprilHalves)).toEqual({ fy: '2026', period: expect.objectContaining({ key: 'Q1' }) })
  })

  it('dönem referansını takvime karşı doğrular', () => {
    expect(periodExists('2026/H2', aprilHalves)).toBe(true)
    expect(periodExists('2026/Q3', aprilHalves)).toBe(false)
    expect(periodExists('2025/Q3', aprilHalves)).toBe(true) // tanımsız yıl → varsayılan
    expect(periodExists('Q3', aprilHalves)).toBe(false)
  })

  it('boşluğa düşen tarih bir döneme ait değildir', () => {
    const gappy: Calendars = { '2026': [
      { key: 'S1', label: 'Sprint 1', start: '2026-01-05', end: '2026-02-16' },
      { key: 'S2', label: 'Sprint 2', start: '2026-02-23', end: '2026-04-06' },
    ] }
    expect(periodAt('2026-02-18', gappy)).toBeNull()
    expect(validatePeriods(gappy['2026']!)).toEqual([])
  })

  it('çakışan, sırasız, tekrarlanan dönemleri reddeder', () => {
    expect(validatePeriods([
      { key: 'A', label: 'A', start: '2026-01-01', end: '2026-06-01' },
      { key: 'A', label: 'A2', start: '2026-05-01', end: '2026-04-01' },
    ])).toEqual([
      "key 'A' is repeated",
      "'A': start must be before end",
      "'A' overlaps 'A' or is out of order",
    ])
    expect(validatePeriods([])).toEqual(['at least one period is required'])
  })
})
