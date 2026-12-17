// Kişi birleştirme (ADR-0010 faz 3 devamı): eski bir `user:<id>` artık başka bir üyedir. Kimlik sıfırlaması sonrası
// günlükte ham id görünen kayıtlar bunun için. Olaylar değişmez; `PersonMerged` okurken eşlenir (people-refs.ts).
// Yalnız sahip/yönetici. `to` ad, e-posta, id ya da referans; `from` eski id (iam'da olmayabilir, doğrulanmaz).
import { Hono, type Context } from 'hono'
import { Person, streamIds } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { isUserRef } from './people-refs'
import { actorOf } from './principal'
import { Invalid, emit, str, text, version } from './setup'

const ADMINS = new Set(['owner', 'admin'])

/** `POST /person-merges {from, to}`. Önünde orgScoped; /people'dan ayrı yol: jwtOnly değil, sahip bwt_ token'ıyla da çalışır. */
export function mergeRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  app.post('/', async (c: Context) => {
    if (!ADMINS.has(c.get('orgRole'))) throw new Invalid('forbidden', 'Only an owner or admin can merge people', 403)
    const fb = fbSource(c.get('orgId')), b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const fromIn = text(b.from, 'from', 1, 120), from = isUserRef(fromIn) ? fromIn : `user:${fromIn}`
    const people = await c.get('people')()
    // Üye listesi yalnız web oturumunda gelir; bwt_ token'ıyla `to` id ya da user:<id> olmalı ve iam'dan çözülür (ensure).
    const toIn = text(b.to, 'to', 1, 120)
    const toRef = isUserRef(toIn) ? toIn : /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(toIn) ? `user:${toIn}` : null
    if (toRef) await people.ensure([toRef])
    const to = people.resolve(toRef ?? toIn, 'to')
    if (!isUserRef(to)) throw new Invalid('invalid_to', 'to must be a member (not an agent or a setup-only name); with an API token, give the id or user:<id>')
    if (from === to) throw new Invalid('same_person', 'from and to are the same')
    if (people.people.some((p) => p.ref === from)) throw new Invalid('from_is_member', 'from is still a member: remove the membership first')
    const stream = streamIds.person(from.slice(5))
    await emit(fb, Person, stream, 'PersonMerged', { from, to }, actorOf(c), await version(fb, stream))
    return c.json({ from, to, name: people.display(to) }, 201)
  })
  return app
}
