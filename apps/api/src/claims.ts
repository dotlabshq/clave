// Agent işi çeker, heartbeat'le tutar, bitirir; insan review verir (ADR-0007). Kurallar domain/claim.ts'te.
//
// Her komut işin okunan sürümüyle yazılır: aynı anda gelen ikinci claim foldbase'ten 409 alır (claim yarışı).
// Lease'in yazı tarafı (düşürme, claim olayları, sessiz yeniden claim) src/lease.ts'te.
import { Hono, type Context } from 'hono'
import type { FoldBase } from '@baseworks/foldbase'
import { NOTE_MAX } from '@clave/schema'
import { Denied, isWaiting, leaseExpired, leaseMs, planClaim, planFinish, requireHolder, requireReview } from './domain/claim'
import { require as requireFlow, type Transition } from './domain/workflow'
import { actorCtx, flowItem } from './approvals'
import { viaOf } from './comments'
import type { FoldBaseSource } from './foldbase'
import type { LiveSession } from './agents'
import { claimRow, claimSessionOf, ensureHeld, runEvent, write, writeClaim, type Row } from './lease'
import { actorOf } from './principal'
import { findItem } from './refs'
import { Invalid, readSetup, str, text, version } from './setup'

export { expireLeases } from './lease'

/** `/items/:id/{claim,progress,finish,review}`. Önünde orgScoped olmalı. */
export function claimRoutes(fbSource: FoldBaseSource, liveSession: LiveSession = async () => null) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>
  const agentOf = (c: Context) => {
    const p = c.get('who')
    if (p?.kind !== 'agent') throw new Invalid('forbidden', 'Only an agent can do this: call clave_session_start { as } first', 403)
    return p.agent as string
  }
  const sessionOf = (c: Context) => { const p = c.get('who'); return p.kind === 'agent' ? p.sessionId : undefined }
  /**
   * Aynı agent olarak çalışan başka bir pencere (#174): lease'i tutan MCP oturumu hâlâ açıksa bu oturum işi yenileyemez.
   * Tutan oturum kapanmışsa (deploy, bitiş) iş bu oturuma geçer: ilerleme olayı yeni oturumu yazar.
   *
   * Aynı pencere yeni bir oturumla da gelebilir (#254, #297): sunucu oturumu unutunca (bir saat boşta, deploy) Claude Code
   * aynı anda iki bağlantı açar, claim birinden, sonraki çağrılar öbüründen gelir. Pencere işi claim'in döndürdüğü `run` ile
   * kendisinin olduğunu gösterir. Bağlantıya (credential) bakılmaz: bir makinedeki bütün pencereler aynı bağlantıyı paylaşır.
   * Lease'i dolmuş iş kimsenin değildir; düşme olayı claim_session'ı silmediği için burada ayrıca bakılır.
   */
  const sameWindow = async (c: Context, row: Row, run: unknown, now: number) => {
    const mine = sessionOf(c), holder = claimSessionOf(row), r = claimRow(row)
    if (!mine || !holder || holder === mine) return
    if (!r.claimedBy || leaseExpired(r, now)) return
    if (str(run) && str(run) === str(row.run_id)) return
    if (await liveSession(holder)) {
      throw new Invalid('held_by_other_session', 'This item was claimed in another session of this agent that is still open. '
        + 'If you claimed it yourself and your client reconnected since, go on with clave_report_progress or clave_finish_item and pass run: the runId clave_claim_item returned. '
        + 'Otherwise another window is working on it: leave it there', 409)
    }
  }
  const load = async (fb: FoldBase, id: string) => {
    const row = await findItem(fb, id)
    const v = await version(fb, row.id)
    if (v === 0) throw new Invalid('not_found', 'No such item', 404)
    return { row, v, r: claimRow(row), flow: await flowItem(fb, row) }
  }
  // Önce akış tablosu (ADR-0010: kim, hangi durumdan), sonra claim'in ince kuralları (sahiplik, lease).
  const gate = async (c: Context, flow: Awaited<ReturnType<typeof flowItem>>, t: Transition) => requireFlow(await actorCtx(c), flow, t)
  // Yük + sessiz yeniden claim (#64): lease'i lapse etmiş kendi işi agent'ın bu adımında yeniden alınır, sonra tablo ve holder.
  const held = async (c: Context, fb: FoldBase, ref: string, agent: string, b: Record<string, unknown>, now: number) => {
    const loaded = await load(fb, ref)
    await sameWindow(c, loaded.row, b.run, now)
    const { row, v } = await ensureHeld(fb, loaded.row, loaded.v, actorOf(c), agent, viaOf(b), now, sessionOf(c))
    return v === loaded.v ? loaded : { row, v, r: claimRow(row), flow: await flowItem(fb, row) }
  }
  const run = <T>(f: () => Promise<T>) => f().catch((e) => {
    if (e instanceof Denied) throw new Invalid(e.code, e.message, e.code === 'forbidden' ? 403 : e.code.startsWith('invalid_') ? 400 : 409)
    if (e instanceof Invalid && e.code === 'conflict') throw new Invalid('conflict', 'The item just changed (another claim or edit): try again', 409)
    throw e
  })

  app.post('/:id/claim', (c) => run(async () => {
    const agent = agentOf(c), fb = fbOf(c), ref = c.req.param('id'), b = await body(c), now = Date.now()
    const ms = leaseMs(b.lease_sec)
    const { row, v, r } = await load(fb, ref), id = row.id
    if (r.claimedBy === agent) await sameWindow(c, row, undefined, now)
    const plan = planClaim(r, agent, now)   // claim'in bekçisi planClaim (sahiplik, lease); tablo: workflow.ts
    const leaseUntil = now + ms
    // İlk olay okunan sürümle: ikinci claim burada 409 alır, sonrası yazılmaz.
    const s = sessionOf(c)
    const { runId } = await writeClaim(fb, row, v, actorOf(c), agent, plan, leaseUntil, viaOf(b), false, s)
    return c.json({ id, runId, leaseUntil }, 201)
  }))

  // Heartbeat: ilerleme + lease'in yeni bitişi; not varsa run'a checkpoint. Beklerken (waiting_*) yalnız yüzde ve not:
  // WorkItemProgressNoted, durum ve lease değişmez (#64). Lease'i lapse etmiş kendi iş önce sessizce yeniden alınır.
  app.post('/:id/progress', (c) => run(async () => {
    const agent = agentOf(c), fb = fbOf(c), ref = c.req.param('id'), b = await body(c), now = Date.now()
    const { row, v, r, flow } = await held(c, fb, ref, agent, b, now), id = row.id
    await gate(c, flow, 'progress')
    requireHolder(r, agent, now)
    const pct = b.pct === undefined ? Number(row.pct ?? 0) : Number(b.pct)
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new Invalid('invalid_pct', 'pct must be 0–100')
    const note = text(b.note ?? '', 'note', 0, NOTE_MAX)
    if (isWaiting(r)) {
      await write(fb, id, v, actorOf(c), [['WorkItemProgressNoted', { pct, ...(note ? { note } : {}), ...viaOf(b) }]])
      if (note) await runEvent(fb, str(row.run_id), 'RunCheckpoint', { step: note, state: {}, cost: 0 }, actorOf(c))
      return c.json({ id, pct, leaseUntil: r.leaseUntil, runId: str(row.run_id), waiting: r.agentState })
    }
    const leaseUntil = now + leaseMs(b.lease_sec)
    const s = sessionOf(c)
    await write(fb, id, v, actorOf(c), [['WorkItemProgressed', { pct, ...(note ? { note } : {}), leaseUntil, ...viaOf(b), ...(s ? { session: s } : {}) }]])
    if (note) await runEvent(fb, str(row.run_id), 'RunCheckpoint', { step: note, state: {}, cost: 0 }, actorOf(c))
    // Lease'i dolan iş sessizce yeni bir run'la alınır: agent güncel run'ı buradan öğrenir.
    return c.json({ id, pct, leaseUntil, runId: str(row.run_id) })
  }))

  app.post('/:id/finish', (c) => run(async () => {
    const agent = agentOf(c), fb = fbOf(c), ref = c.req.param('id'), b = await body(c), now = Date.now()
    const { row, v, r, flow } = await held(c, fb, ref, agent, b, now), id = row.id
    await gate(c, flow, 'finish')
    requireHolder(r, agent, now)
    const lead = (await readSetup(fb)).units.find((u) => u.key === str(row.unit))?.lead ?? ''
    const f = planFinish(r, b.result, lead)
    const note = text(b.note ?? '', 'note', 0, NOTE_MAX), evidence = text(b.evidence ?? '', 'evidence', 0, NOTE_MAX)
    if (f.result === 'done') {
      await write(fb, id, v, actorOf(c), [['WorkItemReviewRequested', { reviewer: f.reviewer, artifacts: evidence ? [evidence] : [], ...viaOf(b) }]])
      return c.json({ id, state: 'review', reviewer: f.reviewer })
    }
    await write(fb, id, v, actorOf(c), [['WorkItemReturnedToHuman', { to: f.reviewer, reason: note || 'agent bitiremedi', ...viaOf(b) }]])
    await runEvent(fb, str(row.run_id), 'RunFinished', { result: 'failed', artifacts: [], cost: 0 }, actorOf(c))
    return c.json({ id, state: 'failed', owner: f.reviewer })
  }))

  // Review insanın kararı: kabul işi kapatır; geri claim'i düşürür, sahip agent kalır ve yeniden claim eder.
  app.post('/:id/review', (c) => run(async () => {
    const fb = fbOf(c), ref = c.req.param('id'), b = await body(c)
    const { row, v, r, flow } = await load(fb, ref), id = row.id
    await gate(c, flow, 'review')
    const result = requireReview(r, b.result), note = text(b.note ?? '', 'note', 0, NOTE_MAX)
    if (result === 'accept') {
      await write(fb, id, v, actorOf(c), [['WorkItemReviewAccepted', { note }], ['WorkItemStatusChanged', { status: 'done' }]])
      if (str(row.run_id)) await runEvent(fb, str(row.run_id), 'RunFinished', { result: 'done', artifacts: [], cost: 0 }, actorOf(c))
      return c.json({ id, status: 'done' })
    }
    if (!note) throw new Invalid('invalid_note', 'Write a note when sending back')
    await write(fb, id, v, actorOf(c), [['WorkItemReviewSentBack', { note }]])
    if (str(row.run_id)) await runEvent(fb, str(row.run_id), 'RunFinished', { result: 'failed', artifacts: [], cost: 0 }, actorOf(c))
    return c.json({ id, state: 'sent_back', owner: str(row.owner) })
  }))

  return app
}
