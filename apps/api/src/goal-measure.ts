// Hedef ölçümü (ADR-0016): `GoalMeasured { value, at, note }`. Ölçüm hedefin gerçeğidir, kurulum değil; bu yüzden
// `/setup`'ın dışında durur ve yalnız sahip/yönetici yazmaz: hedefin sahip biriminin lideri ve o birimin agent'ları da yazar.
// Class C: istek açmaz. Düzeltme yeni bir ölçümdür; silme yok. Sayısal ölçüsü (`measure`) olmayan hedef ölçüm almaz.
import { Hono, type Context } from 'hono'
import { Goal, agentIdOfStream, streamIds } from '@clave/schema'
import type { FoldBaseSource } from './foldbase'
import { actorOf, maySetUp } from './principal'
import { actorCtx } from './approvals'
import { measureOf, measuredProgress } from './goal-progress'
import { Invalid, emit, str, text, version } from './setup'

const LIMIT = 10_000
const SKEW_MS = 5 * 60_000
type Row = Record<string, unknown> & { id: string }

/**
 * Kim ölçer: sahip/yönetici (ve agent'ları, `setup`); hedefin sahip biriminin lideri (`lead`, kişinin adlarından biri);
 * o birimde kayıtlı agent (`agentUnit`). Sahip birimi olmayan hedefi yalnız sahip/yönetici ölçer.
 */
export function mayMeasureGoal(a: { setup: boolean; unit: string; agentUnit?: string | null; lead?: string; names?: string[] }): boolean {
  if (a.setup) return true
  if (!a.unit) return false
  if (a.agentUnit !== undefined) return a.agentUnit === a.unit
  return !!a.lead && (a.names ?? []).includes(a.lead)
}

/** `GET/POST /goals/:fy/:key/measurements`. Önünde orgScoped. */
export function goalMeasureRoutes(fbSource: FoldBaseSource) {
  const app = new Hono()
  const fbOf = (c: Context) => fbSource(c.get('orgId'))
  const load = async (c: Context) => {
    const fb = fbOf(c), { fy, key } = c.req.param() as { fy: string; key: string }
    const stream = streamIds.goal(fy, key)
    const goal = (await fb.query<Row>('clave_goals', { limit: LIMIT })).rows.find((g) => g.id === stream)
    if (!goal) throw new Invalid('not_found', 'No such goal', 404)
    return { fb, fy, key, stream, goal }
  }
  const mayMeasure = async (c: Context, fb: ReturnType<typeof fbOf>, unit: string) => {
    if (maySetUp(c)) return true
    if (!unit) return false
    const me = await actorCtx(c)
    if (me.kind === 'agent') {
      const row = (await fb.query<Row>('clave_agents', { limit: LIMIT })).rows.find((a) => agentIdOfStream(a.id) === me.name)
      return mayMeasureGoal({ setup: false, unit, agentUnit: row && !row.removed_at && str(row.state) !== 'removed' ? str(row.unit) : null })
    }
    const lead = str((await fb.query<Row>('clave_units', { limit: LIMIT })).rows.find((u) => str(u.slug) === unit)?.lead)
    return mayMeasureGoal({ setup: false, unit, lead, names: [me.name, ...(me.aliases ?? [])] })
  }

  app.get('/goals/:fy/:key/measurements', async (c) => {
    const { fb, fy, key, stream, goal } = await load(c)
    const people = await c.get('people')()
    const events = (await fb.readStream(stream, { limit: LIMIT })).filter((e) => e.type === 'GoalMeasured')
    await people.ensure(events.map((e) => e.actor))
    return c.json({
      fy, key, measure: measureOf(goal), canMeasure: !!measureOf(goal) && await mayMeasure(c, fb, str(goal.unit)),
      measurements: events.map((e) => {
        const p = e.payload as { value: number; at: number; note?: string }
        return { value: p.value, at: new Date(p.at).toISOString(), note: str(p.note), by: e.actor.startsWith('user:') ? people.display(e.actor) : e.actor.replace(/^agent:/, '') }
      }).sort((a, b) => a.at.localeCompare(b.at)),
    })
  })

  app.post('/goals/:fy/:key/measurements', async (c) => {
    const { fb, fy, key, stream, goal } = await load(c)
    if (Number(goal.archived ?? 0) === 1) throw new Invalid('archived', 'The goal is archived', 409)
    const m = measureOf(goal)
    if (!m) throw new Invalid('goal_not_measurable', 'This goal has no numeric measure; an owner or admin sets one (update_goal { measure })', 409)
    if (!(await mayMeasure(c, fb, str(goal.unit)))) throw new Invalid('forbidden', 'Only owners, admins, the lead of the goal\'s unit and that unit\'s agents record a measurement', 403)
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const value = typeof b.value === 'number' ? b.value : NaN
    if (!Number.isFinite(value)) throw new Invalid('invalid_value', 'value must be a number')
    const now = Date.now()
    // `at`: ISO tarih/zaman ya da epoch ms; verilmezse şimdi. Gelecek yazılmaz.
    const at = b.at == null || b.at === '' ? now : typeof b.at === 'number' ? b.at : Date.parse(str(b.at))
    if (!Number.isInteger(at) || at <= 0 || at > now + SKEW_MS) throw new Invalid('invalid_at', 'at must be a time that is not in the future (ISO 8601 or epoch ms)')
    await emit(fb, Goal, stream, 'GoalMeasured', { value, at, note: text(b.note ?? '', 'note', 0, 200) }, actorOf(c), await version(fb, stream))
    return c.json({ fy, key, value, at: new Date(at).toISOString(), unit: m.unit, target: m.target, progress: measuredProgress(m, value) }, 201)
  })

  return app
}
