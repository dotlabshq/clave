// Yorum ve yapılı kanıt (ADR-0010 faz 4). İkisi de iş günlüğüne düşen olaydır; durumu değiştirmez.
// Yorum: insan ve agent, her akış durumunda (kapalı işte de). Kanıt: açık işe, işle ilişkisi olan (tutan agent, sahip,
// reviewer, lider, yönetici); iş başına en çok EVIDENCE_MAX (olay geçmişi sayılır: fold sayacı yoksa da doğru).
// Kim neyi yapabilir: domain/workflow.ts. `via`: adımın geldiği yüz (ör. "claude-code"); isteğe bağlı etiket.
import { Hono, type Context } from 'hono'
import type { FoldBase } from '@baseworks/foldbase'
import { EVIDENCE_MAX, EvidenceKind, NOTE_MAX, WorkItem } from '@clave/schema'
import { Denied } from './domain/claim'
import { require as requireFlow } from './domain/workflow'
import { actorCtx, flowItem } from './approvals'
import type { FoldBaseSource } from './foldbase'
import { ensureHeld, viaOf } from './lease'
import { actorOf } from './principal'
import { findItem } from './refs'
import { Invalid, emit, str, text, version } from './setup'

const LIMIT = 10_000
type Row = Record<string, unknown> & { id: string }

export { viaOf }

/** `/items/:id/{comment,evidence}`. Önünde orgScoped olmalı. */
export function commentRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>
  const load = async (fb: FoldBase, id: string) => {
    const row = await findItem(fb, id)
    const v = await version(fb, row.id)
    if (v === 0) throw new Invalid('not_found', 'No such item', 404)
    return { row, v, flow: await flowItem(fb, row) }
  }
  const run = <T>(f: () => Promise<T>) => f().catch((e) => {
    if (e instanceof Denied) throw new Invalid(e.code, e.message, e.code === 'forbidden' ? 403 : 409)
    throw e
  })

  app.post('/:id/comment', (c) => run(async () => {
    const fb = fbOf(c), ref = c.req.param('id'), b = await body(c)
    const { row, v, flow } = await load(fb, ref), id = row.id
    requireFlow(await actorCtx(c), flow, 'comment')
    const payload = { text: text(b.text, 'text', 1, 4000), ...viaOf(b) }
    await emit(fb, WorkItem, id, 'WorkItemCommented', payload, actorOf(c), v)
    return c.json({ id, seq: v + 1 }, 201)
  }))

  app.post('/:id/evidence', (c) => run(async () => {
    const fb = fbOf(c), ref = c.req.param('id'), b = await body(c), p = c.get('who')
    let { row, v, flow } = await load(fb, ref)
    // Tutan agent'ın lease'i lapse etmişse kanıt eklerken sessizce yeniden alır (#64); sahip olmayan agent için tablo karar verir.
    if (p?.kind === 'agent' && str(row.owner) === p.agent) {
      const h = await ensureHeld(fb, row, v, actorOf(c), p.agent as string, viaOf(b), Date.now()).catch((e) => (e instanceof Denied ? null : Promise.reject(e)))
      if (h?.reclaimed) ({ row, v } = h), flow = await flowItem(fb, row)
    }
    const id = row.id
    requireFlow(await actorCtx(c), flow, 'add_evidence')
    const kind = EvidenceKind.safeParse(b.kind)
    if (!kind.success) throw new Invalid('invalid_kind', `kind must be one of ${EvidenceKind.options.join(', ')}`)
    const payload = { kind: kind.data, ref: text(b.ref, 'ref', 1, NOTE_MAX), note: text(b.note ?? '', 'note', 0, NOTE_MAX), ...viaOf(b) }
    const count = (await fb.readStream(id, { limit: LIMIT })).filter((e) => e.type === 'WorkItemEvidenceAdded').length
    if (count >= EVIDENCE_MAX) throw new Invalid('evidence_limit', `An item holds at most ${EVIDENCE_MAX} evidence entries`, 409)
    await emit(fb, WorkItem, id, 'WorkItemEvidenceAdded', payload, actorOf(c), v)
    return c.json({ id, count: count + 1 }, 201)
  }))

  return app
}
