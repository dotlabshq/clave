// Scoped label kuralları (ADR-0012): scope, scope başına tek label, arşiv, süzgeç.
import { describe, expect, it } from 'vitest'
import { applyLabels, matchLabel, scopeOf, type LabelRow } from './labels'

const reg = (...keys: string[]): LabelRow[] => keys.map((key) => ({ key, color: '', description: '', archived: key.startsWith('old') }))
const R = reg('kind::bug', 'kind::incident', 'kind::feature', 'area::billing', 'team::infra::oncall', 'team::infra::lead', 'urgent', 'customer', 'old::x')

describe('scoped labels', () => {
  it('scope son ::\'dan öncesi', () => {
    expect(scopeOf('kind::bug')).toBe('kind')
    expect(scopeOf('team::infra::oncall')).toBe('team::infra')
    expect(scopeOf('urgent')).toBeNull()
  })

  it('aynı scope\'tan yenisi eskisini düşürür; scope\'suz label\'lar birlikte kalır', () => {
    expect(applyLabels(['kind::bug', 'area::billing'], ['kind::incident'], [], R)).toEqual(['area::billing', 'kind::incident'])
    expect(applyLabels(['urgent'], ['customer'], [], R)).toEqual(['customer', 'urgent'])
    expect(applyLabels(['team::infra::lead'], ['team::infra::oncall'], [], R)).toEqual(['team::infra::oncall'])
  })

  it('remove önce uygulanır; aynı label iki kez olmaz', () => {
    expect(applyLabels(['kind::bug', 'urgent'], [], ['urgent'], R)).toEqual(['kind::bug'])
    expect(applyLabels(['urgent'], ['urgent'], [], R)).toEqual(['urgent'])
  })

  it('tanımsız label, aynı istekte aynı scope ve arşivli yeni label reddedilir', () => {
    expect(() => applyLabels([], ['kind::bgu'], [], R)).toThrow(expect.objectContaining({ code: 'unknown_label' }))
    expect(() => applyLabels([], ['kind::bug', 'kind::feature'], [], R)).toThrow(expect.objectContaining({ code: 'label_scope_conflict' }))
    expect(() => applyLabels([], ['old::x'], [], R)).toThrow(expect.objectContaining({ code: 'archived' }))
    expect(applyLabels(['old::x'], ['old::x', 'urgent'], [], R)).toEqual(['old::x', 'urgent'])
  })

  it('süzgeç: tam key ya da scope::*', () => {
    expect(matchLabel(['kind::bug', 'urgent'], 'kind::bug')).toBe(true)
    expect(matchLabel(['kind::bug'], 'kind::*')).toBe(true)
    expect(matchLabel(['team::infra::oncall'], 'team::*')).toBe(false)
    expect(matchLabel(['team::infra::oncall'], 'team::infra::*')).toBe(true)
    expect(matchLabel(['urgent'], 'kind::*')).toBe(false)
  })
})
