// Bağlar (ADR-0010 faz 5): `blocks` (from bitmeden to çekilemez: claimable sayar) ve `relates` (bilgi). Bağ kendi
// stream'idir (`lnk-<id>`); kaldırma olaydır, satır `removed` ile kalır. Yazabilen herkes kurar ve kaldırır.
import { Hono, type Context } from 'hono'
import type { FoldBase } from '@baseworks/foldbase'
import { Link, LinkKind, streamIds } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { actorOf } from './principal'
import { findItem } from './refs'
import { Invalid, emit, str, version } from './setup'

const LIMIT = 10_000
const WRITERS = new Set(['owner', 'admin', 'member', 'agent'])
type Row = Record<string, unknown> & { id: string }
export type LinkRow = { id: string; from: string; to: string; kind: string }

/** Açık bağlar (kaldırılmamış). */
export async function liveLinks(fb: FoldBase): Promise<LinkRow[]> {
  return (await fb.query<Row>('clave_links', { limit: LIMIT })).rows
    .filter((r) => Number(r.removed ?? 0) === 0)
    .map((r) => ({ id: r.id, from: str(r.from_item), to: str(r.to_item), kind: str(r.kind) }))
}

const OPEN = new Set(['planned', 'active'])
/** `to`'yu açık bir `from` engelliyor mu (blocks)? `openOf`: iş id → açık mı. */
export function blockedBy(links: LinkRow[], item: string, openOf: (id: string) => boolean): string[] {
  return links.filter((l) => l.kind === 'blocks' && l.to === item && openOf(l.from)).map((l) => l.from)
}
export const isOpen = (r: Row | undefined) => !!r && OPEN.has(str(r.status))

/** `POST /items/:id/links` ve `DELETE /links/:id`. Önünde orgScoped. */
export function linkRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))
  const writer = (c: Context) => { if (!WRITERS.has(c.get('orgRole'))) throw new Invalid('forbidden', 'Viewers cannot link items', 403) }

  app.post('/items/:id/links', async (c) => {
    writer(c)
    const fb = fbOf(c), b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const kind = LinkKind.safeParse(b.kind ?? 'relates')
    if (!kind.success) throw new Invalid('invalid_kind', `kind must be ${LinkKind.options.join(' or ')}`)
    const from = await findItem(fb, c.req.param('id')), to = await findItem(fb, str(b.to))
    if (from.id === to.id) throw new Invalid('self_link', 'An item cannot be linked to itself')
    if ((await liveLinks(fb)).some((l) => l.kind === kind.data && l.from === from.id && l.to === to.id)) throw new Invalid('exists', 'This link already exists', 409)
    const id = streamIds.link()
    await emit(fb, Link, id, 'LinkMade', { from: from.id, to: to.id, kind: kind.data }, actorOf(c), 0)
    return c.json({ id, from: from.id, to: to.id, kind: kind.data }, 201)
  })

  app.delete('/links/:id', async (c) => {
    writer(c)
    const fb = fbOf(c), id = c.req.param('id')
    const link = (await liveLinks(fb)).find((l) => l.id === id)
    if (!link) throw new Invalid('not_found', 'No such link, or it was removed', 404)
    await emit(fb, Link, id, 'LinkRemoved', { reason: '' }, actorOf(c), await version(fb, id))
    return c.json({ id, removed: true })
  })

  return app
}
