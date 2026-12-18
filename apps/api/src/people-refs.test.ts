import { describe, expect, it } from 'vitest'
import { emailOf, makeResolver, peopleOf } from './people-refs'
import { Invalid } from './setup'

const members = [
  { id: 'm1', org_id: 'o', user_id: 'u-ada', role: 'owner', created_at: 0, updated_at: 0, name: 'Ada L', email: 'ada@example.com' },
  { id: 'm2', org_id: 'o', user_id: 'u-ayse', role: 'member', created_at: 0, updated_at: 0, email: 'ayse@dev.localhost' },
] as never
const r = makeResolver(peopleOf(members, ['software']), ['Ayşe K.', 'Can D.'])
const code = (f: () => unknown) => { try { f(); return null } catch (e) { return e instanceof Invalid ? e.code : 'other' } }

describe('kişi referansları (ADR-0010 faz 3)', () => {
  it('ad, e-posta, id ve referans aynı üyeye çözülür; agent adı kendisi; boş boş', () => {
    for (const t of ['Ada L', 'ada l', 'ada@example.com', 'u-ada', 'user:u-ada']) expect(r.resolve(t)).toBe('user:u-ada')
    expect(r.resolve('ayse@dev.localhost')).toBe('user:u-ayse')
    expect(r.resolve('software')).toBe('software')
    expect(r.resolve('')).toBe('')
  })
  it('kurulumdaki ad (üye olmasa da) kabul; bilinmeyen 400', () => {
    expect(r.resolve('Ayşe K.')).toBe('Ayşe K.')
    expect(code(() => r.resolve('coordinator'))).toBe('unknown_person')
  })
  it('görünen ad: üye adı, yoksa e-posta; agent ve eski ad olduğu gibi; aliases ad ve e-postayı içerir', () => {
    expect(r.display('user:u-ada')).toBe('Ada L')
    expect(r.display('user:u-ayse')).toBe('ayse@dev.localhost')
    expect(r.display('software')).toBe('software')
    expect(r.display('Ayşe K.')).toBe('Ayşe K.')
    expect(r.kindOf('software')).toBe('agent')
    expect(r.aliases('user:u-ada')).toEqual(['user:u-ada', 'Ada L', 'ada@example.com'])
  })
  it('birleştirme: eski ref yeni üyeye çözülür, adı görünür, aliases eski ref\'i içerir; çözülemeyen user ref "kişi <id>"', () => {
    const m = makeResolver(peopleOf(members, []), [], undefined, new Map([['user:u-eski', 'user:u-ada']]))
    expect(m.display('user:u-eski')).toBe('Ada L')
    expect(m.resolve('user:u-eski')).toBe('user:u-ada')
    expect(m.aliases('user:u-ada')).toEqual(['user:u-ada', 'Ada L', 'ada@example.com', 'user:u-eski'])
    expect(m.display('user:01a18879-cd65-7bbc')).toBe('person 01a18879')
    const chain = makeResolver(peopleOf(members, []), [], undefined, new Map([['user:u-eski', 'user:u-ara'], ['user:u-ara', 'user:u-ada']]))
    expect(chain.display('user:u-eski')).toBe('Ada L')
    expect(chain.aliases('user:u-ada')).toEqual(['user:u-ada', 'Ada L', 'ada@example.com', 'user:u-eski', 'user:u-ara'])
    expect(r.display('user:yok')).toBe('person yok')
  })
  it('aynı adlı iki üye 409', () => {
    const twin = { id: 'm3', org_id: 'o', user_id: 'u-2', role: 'member', created_at: 0, updated_at: 0, name: 'Ada L', email: 'x@y' }
    const dup = makeResolver(peopleOf([...(members as unknown as object[]), twin] as never, []))
    expect(code(() => dup.resolve('Ada L'))).toBe('ambiguous_person')
  })
})

describe('emailOf: eklentiye giden e-posta (faturalama, #287)', () => {
  const iam = async (ids: string[]) => ids.filter((id) => id === 'u-iam').map((id) => ({ id, email: 'iam@example.com', name: null }))
  const people = async () => makeResolver(peopleOf(members, []), [], iam)
  it('üye listesinden; orada yoksa iam\'dan; ikisinde de yoksa yok', async () => {
    expect(await emailOf(people, 'u-ada')).toBe('ada@example.com')
    expect(await emailOf(people, 'u-iam')).toBe('iam@example.com')
    expect(await emailOf(people, 'u-none')).toBeUndefined()
  })
  it('org bağlamı yoksa ya da kişiler okunamazsa undefined, hata değil', async () => {
    expect(await emailOf(undefined, 'u-ada')).toBeUndefined()
    expect(await emailOf(async () => { throw new Error('down') }, 'u-ada')).toBeUndefined()
  })
})
