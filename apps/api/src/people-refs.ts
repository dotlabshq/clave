// Kişi referansları (ADR-0010 faz 3). Kişi alanları (sahip, reviewer, assignee, `to`) yeni yazımlarda referans taşır:
// insan `user:<iam id>`, agent plandaki adı (org içinde tekil ve değişmez). API ad, e-posta ya da id kabul eder ve
// çözer; çözemezse 400 `unknown_person`: hayalet sahip ("coordinator") bir daha oluşmaz.
//
// Eski kayıtlar ad metni taşır; göç yok, okurken eşlenir: `display` referansı ada çevirir, ad metnini olduğu gibi
// bırakır. Kurulumdaki (birim lideri, üyeler) adlar üye olmayan kişiler olabilir (demo org'lar): o adlar sahip
// olarak kabul edilir. clave kural yazmaz: üyeler ve adları org-service'ten (iam'dan birleşik), agent'lar plandan.
import type { Membership } from '@baseworks/org'
import { parseAgentId } from '@clave/schema'
import { Invalid } from './setup'

export type Person = { ref: string; name: string; email?: string; kind: 'human' | 'agent' }

declare module 'hono' {
  // orgScoped kurar: org'un kişileri, istek başına bir kez (tembel).
  interface ContextVariableMap { people: () => Promise<Resolver> }
}

export const isUserRef = (s: string) => s.startsWith('user:')
const norm = (s: string) => s.trim().toLocaleLowerCase('tr')

export function peopleOf(members: Membership[], agents: string[]): Person[] {
  const humans = members.map((m) => ({ ref: `user:${m.user_id}`, name: (m as { name?: string }).name ?? '', email: m.email, kind: 'human' as const }))
  return [...humans, ...agents.map((a) => ({ ref: a, name: a, kind: 'agent' as const }))]
}

export type Lookup = (ids: string[]) => Promise<Array<{ id: string; email: string | null; name: string | null }>>

export interface Resolver {
  people: Person[]
  /** Listede olmayan `user:<id>` referanslarını iam'dan adlarıyla ekler (üye listesi yalnız web oturumunda gelir). */
  ensure(refs: Iterable<string>): Promise<void>
  /** Ad, e-posta, iam id ya da referans → referans. Boş → boş. Bilinmeyen 400, aynı adlı iki üye 409. */
  resolve(text: string, field?: string): string
  /** Referans → görünen ad; ad metni olduğu gibi. */
  display(ref: string): string
  kindOf(ref: string): 'human' | 'agent'
  /** Aktörün eşleşebileceği her yazım: referans, ad, e-posta (eski kayıtlar ad taşır). */
  aliases(ref: string): string[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Ad, e-posta, id ya da referans → referans; API token'ıyla da (bwt_). Üye listesi yalnız web oturumunda gelir, bwt_'de boştur:
 * id ve `user:<id>` iam'dan çözülür (ensure, person-merge.ts deseni); ad ya da e-posta bulunamazsa `known()`daki referanslar
 * (org'da geçen kişiler) iam'dan yüklenip bir kez daha denenir. Bilinmeyen yine 400 `unknown_person`.
 */
export async function resolvePerson(people: Resolver, text: string, field: string, known: () => Promise<string[]>): Promise<string> {
  const t = text.trim()
  if (!t) return ''
  const asRef = isUserRef(t) ? t : UUID.test(t) ? `user:${t}` : null
  if (asRef) {
    await people.ensure([asRef])
    return people.resolve(asRef, field)
  }
  try { return people.resolve(t, field) } catch (e) {
    if (!(e instanceof Invalid) || e.code !== 'unknown_person') throw e
    await people.ensure(await known())
    return people.resolve(t, field)
  }
}

/** Kişinin e-postası: org'un üye listesinden, orada yoksa iam'dan. Okunamazsa undefined; çağıran onsuz devam eder. */
export async function emailOf(people: (() => Promise<Resolver>) | undefined, userId: string): Promise<string | undefined> {
  if (!people) return undefined
  try {
    const ref = `user:${userId}`, r = await people()
    await r.ensure([ref])
    return r.people.find((p) => p.ref === ref)?.email || undefined
  } catch (e) {
    console.warn(`clave-api: could not read the caller's email (${(e as Error).name})`)
    return undefined
  }
}

/** Çözülemeyen `user:<id>` için görünen ad: iam'da olmayan (ör. kimlik sıfırlaması öncesi) hesap. */
export const unknownName = (ref: string) => `person ${ref.slice(5, 13)}`

/**
 * `known`: kurulumdan gelen adlar (liderler, üyeler); üye olmasalar da sahip olabilirler. `lookup`: iam resolveUsers.
 * `merged`: eski ref → yeni ref (PersonMerged): okurken eşlenir; eski ref'li kayıtlar yeni kişinindir.
 */
export function makeResolver(people: Person[], known: string[] = [], lookup?: Lookup, merged: Map<string, string> = new Map()): Resolver {
  const byRef = new Map(people.map((p) => [p.ref, p]))
  const knownSet = new Set(known.map(norm))
  // Zincir izlenir (eski → ara → yeni): her birleştirme kendi anındaki hedefi yazar. Döngüye karşı sınır.
  const canon = (ref: string) => { let r = ref; for (let i = 0; i < 10 && merged.has(r); i++) r = merged.get(r)!; return r }
  const oldRefsOf = (ref: string) => [...merged.keys()].filter((from) => from !== ref && canon(from) === ref)
  return {
    people,
    async ensure(refs) {
      const missing = [...new Set([...refs].map(canon).filter((r) => isUserRef(r) && !byRef.has(r)))].map((r) => r.slice(5))
      if (!missing.length || !lookup) return
      for (const u of await lookup(missing).catch(() => [])) {
        const person: Person = { ref: `user:${u.id}`, name: u.name ?? '', email: u.email ?? undefined, kind: 'human' }
        byRef.set(person.ref, person); people.push(person)
      }
    },
    resolve(text, field = 'owner') {
      const t = canon(text.trim())
      if (!t) return ''
      if (byRef.has(t)) return t
      const n = norm(t)
      if (isUserRef(t) && byRef.has(t)) return t
      const hits = people.filter((p) => p.kind === 'human' && (norm(p.name) === n || (p.email && norm(p.email) === n) || p.ref === `user:${t}`))
      if (hits.length > 1) throw new Invalid('ambiguous_person', `${t}: several members share this name; use the email or id`, 409)
      if (hits.length === 1) return hits[0]!.ref
      // Agent'ın çıplak adı (`infra`): o adda tek agent varsa odur; birden çok kişide varsa kimlik (`infra@ada`) istenir.
      const agents = people.filter((p) => p.kind === 'agent' && parseAgentId(p.ref).name === n)
      if (agents.length > 1) throw new Invalid('ambiguous_person', `${t}: several people have an agent with this name; use one of ${agents.map((p) => p.ref).join(', ')}`, 409)
      if (agents.length === 1) return agents[0]!.ref
      if (knownSet.has(n)) return t
      throw new Invalid('unknown_person', `${t}: no member or agent with this name in the org (field: ${field})`)
    },
    display(ref) {
      const r = canon(ref), p = byRef.get(r)
      return p ? (p.name || p.email || r) : isUserRef(r) ? unknownName(r) : r
    },
    kindOf(ref) {
      return byRef.get(canon(ref))?.kind ?? 'human'
    },
    aliases(ref) {
      const r = canon(ref), p = byRef.get(r)
      return [...(p ? [r, p.name, p.email ?? '', ...(p.kind === 'agent' ? [parseAgentId(r).name] : [])].filter(Boolean) : [r]), ...oldRefsOf(r)]
    },
  }
}
