// Kurulum arşivi (ADR-0008) uçtan uca: engeller, birimin açık işlerini taşıma, arşivdekine yeni bağ yok,
// kapalı iş bağını korur, geri alma. `just infra` + `.env.local`; biri yoksa atlanır. Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { createApp } from './index'
import { devLogin } from './testing/dev-login'

const env = process.env
const ready = !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.ORG_SERVICE_URL && env.AUTH_ORIGIN &&
  env.AUTH_DEV_PASSWORD && env.AUTH_JWKS_URI)

type PlanItem = { id: string; unit: string; goal: string; status: string; journal: Array<{ what: string }> }
type Plan = {
  units: Record<string, { name: string; archived?: true }>; lines: Array<{ id: string; archived?: true }>
  projects: Array<{ id: string; archived?: true }>; items: PlanItem[]
  years: Record<string, { goals: Array<{ id: string; archived?: true }> }>
}

describe.skipIf(!ready)('kurulum arşivi (gerçek auth + org-service + foldbase)', () => {
  const fb = foldbaseFromEnv()
  const app = createApp(fb, { orgServiceUrl: env.ORG_SERVICE_URL! })
  const fy = String(new Date().getUTCFullYear())
  let token: string
  let org: { id: string; slug: string }
  let unitOld: string, unitNew: string, line: string, project: string, goal: string, openId: string, doneId: string

  const call = (method: string, path: string, body?: unknown) => app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, 'x-org-id': org.id, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = async <T = Record<string, unknown>>(method: string, path: string, body?: unknown) => {
    const r = await call(method, path, body)
    return { status: r.status, body: (await r.json()) as T }
  }
  const plan = async () => (await json<Plan>('GET', '/plan.json')).body
  const item = (b: Record<string, unknown>) => ({ year: fy, q: 'Q1', title: 'iş', owner: 'Ayşe K.', ...b })

  beforeAll(async () => {
    token = await devLogin()
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e arşiv ${Date.now().toString(36)}` }),
    })
    org = ((await r.json()) as { org: { id: string; slug: string } }).org
    unitOld = (await json<{ key: string }>('POST', '/setup/units', { name: 'Eski Ekip', lead: 'Ayşe K.' })).body.key
    unitNew = (await json<{ key: string }>('POST', '/setup/units', { name: 'Yeni Ekip', lead: 'Ayşe K.' })).body.key
    line = (await json<{ key: string }>('POST', '/setup/lines', { name: 'Ürün' })).body.key
    project = (await json<{ key: string }>('POST', '/setup/projects', { name: 'Atlas', line })).body.key
    goal = (await json<{ key: string }>('POST', '/setup/goals', { fy, line, title: 'İlk müşteri' })).body.key
    openId = (await json<{ id: string }>('POST', '/items', item({ unit: unitOld, title: 'açık', goal, project }))).body.id
    doneId = (await json<{ id: string }>('POST', '/items', item({ unit: unitOld, title: 'kapalı', goal, status: 'done' }))).body.id
  }, 30_000)

  afterAll(async () => {
    if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token }).deleteOrg(org.id)
  })

  it('birim: açık işi varsa hedef birim ister; taşır, kapalı iş kalır; arşivdeki birime iş açılmaz', async () => {
    expect((await json('POST', `/setup/units/${unitOld}/archive`)).body).toMatchObject({ error: 'has_open_items' })
    expect((await call('POST', `/setup/units/${unitOld}/archive`, { moveTo: unitOld })).status).toBe(400)
    expect((await call('POST', `/setup/units/${unitOld}/archive`, { moveTo: 'yok' })).status).toBe(400)
    expect((await json('POST', `/setup/units/${unitOld}/archive`, { moveTo: unitNew })).body).toEqual({ key: unitOld, archived: true, moved: 1 })

    const p = await plan()
    expect(p.units[unitOld]).toMatchObject({ archived: true })
    expect(p.units[unitNew]!.archived).toBeUndefined()
    const open = p.items.find((i) => i.id === openId)!
    expect(open.unit).toBe(unitNew)
    expect(open.journal.at(-1)!.what).toContain('moved to unit')
    expect(p.items.find((i) => i.id === doneId)!.unit).toBe(unitOld)

    expect((await json('POST', '/items', item({ unit: unitOld }))).body).toMatchObject({ error: 'invalid_unit' })
    expect((await json('POST', `/setup/units/${unitOld}/archive`)).body).toMatchObject({ error: 'archived' })
  })

  it('arşivdeki anahtar dolu: aynı adla yeni birim -2 alır; geri al iki kez olmaz', async () => {
    expect((await json('POST', '/setup/units', { name: 'Eski Ekip' })).body).toEqual({ key: `${unitOld}-2` })
    expect((await call('POST', `/setup/units/${unitOld}/restore`)).status).toBe(200)
    expect((await json('POST', `/setup/units/${unitOld}/restore`)).body).toMatchObject({ error: 'not_archived' })
    const s = (await json<{ units: Array<{ key: string; archived: boolean }> }>('GET', '/setup')).body
    expect(s.units.find((u) => u.key === unitOld)!.archived).toBe(false)
  })

  it('iş kolu hedef ve projeye, hedef ve proje açık işe bağlıyken arşivlenmez', async () => {
    const l = await json<{ error: string; message: string }>('POST', `/setup/lines/${line}/archive`)
    expect(l.status).toBe(409)
    expect(l.body.message).toContain('1 goal and 1 project')
    expect((await json('POST', `/setup/goals/${fy}/${goal}/archive`)).body).toMatchObject({ error: 'has_open_items' })
    expect((await json('POST', `/setup/projects/${project}/archive`)).body).toMatchObject({ error: 'has_open_items' })
  })

  it('iş kapanınca hedef, proje ve iş kolu arşivlenir; kapalı iş bağını korur, yeni bağ yok', async () => {
    expect((await call('PUT', `/items/${openId}`, { title: 'açık', goal, project, status: 'done' })).status).toBe(200)
    expect((await call('POST', `/setup/goals/${fy}/${goal}/archive`, { reason: 'ulaşıldı' })).status).toBe(200)
    expect((await call('POST', `/setup/projects/${project}/archive`)).status).toBe(200)
    expect((await call('POST', `/setup/lines/${line}/archive`)).status).toBe(200)

    // Arşivli hedefi ve projesi olan kapalı iş düzenlenebilir; bağlar yerinde.
    expect((await call('PUT', `/items/${openId}`, { title: 'açık (kanıtlı)', goal, project, status: 'done', evidence: 'x' })).status).toBe(200)
    expect((await json('POST', '/items', item({ unit: unitNew, goal }))).body).toMatchObject({ error: 'invalid_goal' })
    expect((await json('POST', '/items', item({ unit: unitNew, project }))).body).toMatchObject({ error: 'invalid_project' })
    expect((await json('POST', '/setup/goals', { fy, line, title: 'Yeni hedef' })).body).toMatchObject({ error: 'invalid_line' })
    expect((await json('POST', '/setup/projects', { name: 'Beta', line })).body).toMatchObject({ error: 'invalid_line' })

    const p = await plan()
    expect(p.lines.find((x) => x.id === line)).toMatchObject({ archived: true })
    expect(p.projects.find((x) => x.id === project)).toMatchObject({ archived: true })
    expect(p.years[fy]!.goals.find((x) => x.id === goal)).toMatchObject({ archived: true })
    expect(p.items.find((i) => i.id === openId)).toMatchObject({ goal, status: 'done' })

    // Arşivdeki iş kolu özet düğümü vermez.
    const nodes = (await json<{ nodes: Array<{ node: string }> }>('GET', '/summaries/stale?all=1')).body.nodes
    expect(nodes.some((n) => n.node.includes(`/line/${line}/`))).toBe(false)
  })

  it('bilinmeyen kayıt 404', async () => {
    expect((await call('POST', '/setup/units/yok/archive')).status).toBe(404)
    expect((await call('POST', `/setup/goals/${fy}/yok/archive`)).status).toBe(404)
  })
})
