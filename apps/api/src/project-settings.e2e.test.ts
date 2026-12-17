// Project settings (ADR-0013 faz 1) uçtan uca: sub-project'in boş alanları parent'tan, lead lead'i değiştiremez, freeze Class A
// isteği 409 `frozen` yapar (parent'tan da) ve whoami/plan.json gösterir, onaycı listesi isteği ilk onaycıya atar.
// Faz 2: soru askTargets'taki bir agent'a gider, o agent inbox'ında görür ve cevaplar; iş handoffTargets'taki agent'a devredilir.
// `just realm-test` (yerel realm); yoksa atlanır. Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { roleAgent } from './testing/agents'
import { devSession, type DevSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const ready = !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD)

type Got = { own: Record<string, unknown>; effective: Record<string, unknown> & { frozen: boolean }; from: Record<string, string>; canEdit: boolean; subProjects: string[] }

describe.skipIf(!ready)('project settings (ADR-0013 faz 1)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  let admin: string, a1: string, infra: string, org: { id: string }
  // Agent kimliği ad@handle: handle kaydeden kişinin (admin), ilk kayıttan okunur.
  // Agent kimliği ad@handle (iam'ın), rol agent'ının token'ından (#174).
  const ids: Record<string, string> = {}
  const ID = (n: string) => ids[n]!
  let me: DevSession

  const json = async (token: string, method: string, path: string, body?: unknown) => {
    const r = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(token === admin ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: r.status, body: (await r.json()) as Record<string, unknown> }
  }
  const settings = async (key: string) => (await json(admin, 'GET', `/projects/${key}/settings`)).body as unknown as Got
  const held = async (project: string) => {
    const id = ((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'iş', project })).body as { id: string }).id
    expect((await json(a1, 'POST', `/items/${id}/claim`, {})).status).toBe(201)
    return id
  }

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e settings ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string } }).org
    await json(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    { const r = await roleAgent(me, org.id, 'a1', { app }); ids['a1'] = r.id; a1 = r.token }
    { const r = await roleAgent(me, org.id, 'infra', { app }); ids['infra'] = r.id; infra = r.token }
    await json(admin, 'POST', '/setup/projects', { name: 'Base' })
    await json(admin, 'POST', '/setup/projects', { name: 'Fold', parent: 'base' })
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('varsayılanlar; parent\'a yazılan sub-project\'te etkin, kendi değeri öne geçer; null mirası geri getirir', async () => {
    expect(await settings('fold')).toMatchObject({ effective: { lead: null, approvers: { classA: [], classB: [] }, frozen: false }, from: { lead: 'default' }, canEdit: true })
    expect((await json(admin, 'PUT', '/projects/base/settings', { reviewer: 'Ayşe K.', askTargets: ['infra', 'a1'], approvers: { classA: ['Ayşe K.'] } })).status).toBe(200)
    expect(await settings('fold')).toMatchObject({ effective: { reviewer: 'Ayşe K.', askTargets: [ID('infra'), ID('a1')], approvers: { classA: ['Ayşe K.'], classB: [] } }, from: { reviewer: 'parent', askTargets: 'parent' } })
    await json(admin, 'PUT', '/projects/fold/settings', { askTargets: ['infra'] })
    expect(await settings('fold')).toMatchObject({ own: { askTargets: [ID('infra')] }, effective: { askTargets: [ID('infra')] }, from: { askTargets: 'own' } })
    await json(admin, 'PUT', '/projects/fold/settings', { askTargets: null })
    expect((await settings('fold')).from.askTargets).toBe('parent')
    expect((await settings('base')).subProjects).toEqual(['fold'])
  })

  it('doğrulama: bilinmeyen kişi, geçmiş freeze bitişi, nedeni olmayan freeze, olmayan project', async () => {
    expect((await json(admin, 'PUT', '/projects/base/settings', { reviewer: 'Nobody X.' })).body).toMatchObject({ error: 'unknown_person' })
    expect((await json(admin, 'PUT', '/projects/base/settings', { freeze: { on: true, reason: 'x', until: Date.now() - 1000 } })).body).toMatchObject({ error: 'invalid_freeze' })
    expect((await json(admin, 'PUT', '/projects/base/settings', { freeze: { on: true, reason: '' } })).body).toMatchObject({ error: 'invalid_reason' })
    expect((await json(admin, 'GET', '/projects/nope/settings')).status).toBe(404)
    expect((await json(a1, 'PUT', '/projects/base/settings', { reviewer: null })).status).toBe(403)
  })

  it('freeze parent\'ta açık: sub-project\'in işinde Class A 409 frozen, Class B açılır; whoami ve plan.json gösterir; kapanınca açılır', async () => {
    expect((await json(admin, 'PUT', '/projects/base/settings', { freeze: { on: true, reason: 'Nomad upgrade' } })).status).toBe(200)
    const id = await held('fold')
    expect((await json(a1, 'POST', `/items/${id}/request`, { action: 'prod_config', why: 'deploy' })).body).toMatchObject({ error: 'frozen' })
    expect((await json(a1, 'GET', '/whoami')).body).toMatchObject({ freezes: expect.arrayContaining([{ project: 'fold', reason: 'Nomad upgrade', until: null }]) })
    const plan = (await json(admin, 'GET', '/plan.json')).body as { projects: Array<{ id: string; freeze?: unknown }> }
    expect(plan.projects.find((p) => p.id === 'base')).toMatchObject({ freeze: { reason: 'Nomad upgrade' } })
    const b = await json(a1, 'POST', `/items/${id}/request`, { why: 'emin değilim', confidence: 0.5 })
    expect(b.body).toMatchObject({ cls: 'B', opened: true })
    await json(admin, 'POST', `/approvals/${b.body.id}/decide`, { decision: 'ok' })
    await json(admin, 'PUT', '/projects/base/settings', { freeze: { on: false, reason: '' } })
    expect((await json(a1, 'GET', '/whoami')).body).not.toHaveProperty('freezes')
    expect((await json(a1, 'POST', `/items/${id}/request`, { action: 'prod_config', why: 'deploy' })).body).toMatchObject({ cls: 'A', opened: true, assignee: 'Ayşe K.' })
  })

  it('faz 2: soru agent\'a gider, onun inbox\'ında; o cevaplar, soran sürer; hedef dışı 403', async () => {
    await json(admin, 'PUT', '/projects/base/settings', { askTargets: ['infra'], handoffTargets: ['infra'] })
    const id = await held('fold')
    expect((await json(a1, 'POST', `/items/${id}/ask`, { question: 'x?', to: 'Ayşe K.' })).body).toMatchObject({ error: 'not_a_target' })
    const q = await json(a1, 'POST', `/items/${id}/ask`, { question: 'Consul kaydı neden yok?', to: 'infra' })
    expect(q.body).toMatchObject({ opened: true, assignee: ID('infra') })
    expect(((await json(infra, 'GET', '/inbox')).body as { requests: Array<{ id: string }> }).requests.map((r) => r.id)).toContain(q.body.id)
    expect(((await json(a1, 'GET', '/inbox')).body as { requests: unknown[] }).requests).toEqual([])
    const r = await json(infra, 'POST', `/approvals/${q.body.id}/answer`, { answer: 'image pull: tag silinmiş' })
    expect(r.body).toMatchObject({ state: 'running' })
  })

  it('faz 2: devir: tutan agent handoffTargets\'taki agent\'a verir; claim düşer, günlükte; hedef dışı ve tutmayan 403', async () => {
    const id = await held('fold')
    expect((await json(infra, 'POST', `/items/${id}/handoff`, { to: 'infra' })).status).toBe(403)
    expect((await json(a1, 'POST', `/items/${id}/handoff`, { to: 'Ayşe K.' })).body).toMatchObject({ error: 'not_a_target' })
    expect((await json(a1, 'POST', `/items/${id}/handoff`, { to: 'infra', note: 'DNS tarafı sizde' })).body).toMatchObject({ owner: ID('infra'), ownerKind: 'agent' })
    const plan = (await json(admin, 'GET', '/plan.json')).body as { items: Array<{ id: string; owner: string; agent?: unknown; journal: Array<{ what: string }> }> }
    const it = plan.items.find((i) => i.id === id)!
    expect(it.owner).toBe(ID('infra'))
    expect(it.agent).toBeUndefined()
    expect(it.journal.map((j) => j.what)).toContain(`handed off to ${ID('infra')}: DNS tarafı sizde`)
    expect((await json(infra, 'POST', `/items/${id}/claim`, {})).status).toBe(201)
  })

  it('API token\'ı (bwt_): üye listesi yokken kişi id, user:<id> ya da adla çözülür (koordinatör hatası, 0.6.0)', async () => {
    const bwt = ((await json(admin, 'POST', '/me/tokens', { name: 'settings e2e' })).body as { secret: string }).secret
    const sub = (JSON.parse(Buffer.from(admin.split('.')[1]!, 'base64url').toString()) as { sub: string }).sub
    const me = ((await json(admin, 'GET', '/people')).body as { members: Array<{ user_id: string; name?: string; email?: string }> }).members.find((m) => m.user_id === sub)!
    const name = me.name || me.email!
    for (const lead of [`user:${sub}`, sub, name]) {
      const r = await json(bwt, 'PUT', '/projects/base/settings', { lead, approvers: { classA: [lead] }, askTargets: [lead, 'infra'] })
      expect(r.status, `lead=${lead}: ${JSON.stringify(r.body)}`).toBe(200)
      expect(r.body).toMatchObject({ own: { lead: name, approvers: { classA: [name] }, askTargets: [name, ID('infra')] } })
    }
    expect((await json(bwt, 'PUT', '/projects/base/settings', { reviewer: 'Nobody X.' })).body).toMatchObject({ error: 'unknown_person' })
    await json(admin, 'PUT', '/projects/base/settings', { lead: null, approvers: { classA: ['Ayşe K.'] }, askTargets: ['infra'] })
  }, 30_000)
})
