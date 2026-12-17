// foldbase'e göndermeden önce tanımları sunucunun kurallarına karşı denetler
// (foldbase go/internal/readmodel/types.go regex'leri). Gerçek sunucuya karşı kayıt testi ayrı.
import { describe, expect, it } from 'vitest'
import { ALL, policies } from './projections'
import { Agent, Approval, Batch, Calendar, Counter, Goal, Heartbeat, Label, Line, Link, Loop, Memory, Person, Project, Run, Session, Summary, Unit, WorkItem } from './events'

const identifierRe = /^[a-z][a-z0-9_]*$/
const eventTypeRe = /^[A-Z][A-Za-z0-9]+$/
// Kolon/tablo adı olarak sorun çıkaran SQLite + Postgres anahtar kelimeleri (tırnaksız kullanılıyorlar).
const RESERVED = new Set(('abort action add after all alter analyze and as asc attach autoincrement before begin between by ' +
  'cascade case cast check collate column commit conflict constraint create cross current current_date current_time ' +
  'current_timestamp current_user database default deferrable deferred delete desc detach distinct do drop each else end ' +
  'escape except exclusive exists explain fail filter for foreign from full glob group having if ignore immediate in index ' +
  'indexed initially inner insert instead intersect into is isnull join key left like limit match natural no not notnull ' +
  'null of offset on or order outer over plan pragma primary query raise recursive references regexp reindex release ' +
  'rename replace restrict returning right rollback row rows savepoint select set table temp temporary then to ' +
  'transaction trigger union unique update user using vacuum values view virtual when where window with without').split(' '))

const aggregates = { Agent, Approval, Batch, Calendar, Counter, Goal, Heartbeat, Label, Line, Link, Loop, Memory, Person, Project, Run, Session, Summary, Unit, WorkItem }

describe('olaylar', () => {
  it('adları PascalCase ve tüm aggregate\'lar arasında tekil', () => {
    const seen = new Map<string, string>()
    for (const [agg, cat] of Object.entries(aggregates)) {
      for (const type of Object.keys(cat.schemas)) {
        expect(type, type).toMatch(eventTypeRe)
        expect(seen.get(type), `${type}: ${seen.get(type)} ve ${agg}`).toBeUndefined()
        seen.set(type, agg)
      }
    }
  })
})

describe('projeksiyonlar', () => {
  const allEvents = new Set(Object.values(aggregates).flatMap((c) => Object.keys(c.schemas)))

  for (const { def } of ALL) {
    it(`${def.name}: ad, kolonlar ve kurallar geçerli`, () => {
      expect(def.name).toMatch(/^clave_[a-z0-9_]+$/)
      for (const col of Object.keys(def.columns)) {
        expect(col, `${def.name}.${col}`).toMatch(identifierRe)
        expect(RESERVED.has(col), `${def.name}.${col} SQL anahtar kelimesi`).toBe(false)
      }
      expect(Object.keys(def.on).length).toBeGreaterThan(0)
      for (const [type, rule] of Object.entries(def.on)) {
        expect(allEvents.has(type), `${def.name}: bilinmeyen olay ${type}`).toBe(true)
        for (const col of Object.keys(rule.set ?? {})) expect(def.columns[col], `${def.name}.${col} tipi yok`).toBeDefined()
      }
    })
  }

  it('policy\'ler yalnız tanımlı projeksiyonlara bakar', () => {
    const names = new Set(ALL.map((p) => p.def.name))
    for (const p of policies) expect(names.has(p.name), p.name).toBe(true)
  })
})
