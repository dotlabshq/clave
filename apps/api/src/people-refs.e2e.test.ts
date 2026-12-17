// Kişi referansları uçtan uca (ADR-0010 faz 3): sahip ad/e-postayla verilir, referans yazılır, plan ve günlük adı
// gösterir; bilinmeyen sahip 400; kurulumdaki ad kabul; üye reviewer değilse review/decide 403; whoami org'suz da
// cevap verir. `just infra` (e2e profili: auth2/ayse) + `.env.local`; yoksa atlanır. Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { WorkItem, streamIds } from '@clave/schema'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { roleAgent } from './testing/agents'
import { auth2Up, ayseSession, devSession, type DevSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const auth2 = await auth2Up()
const ready = auth2 && !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD)

type PlanItem = { id: string; owner: string; allowed: string[]; journal: Array<{ who: string; what: string }> }

describe.skipIf(!ready)('kişi referansları (admin + ayse + agent)', () => {
  const fbSource = foldbaseFromEnv()
  const app = createApp(fbSource, { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  let admin: string, ayse: string, a1: string, org: { id: string; slug: string }
  // Agent kimliği ad@handle: handle kaydeden kişinin (admin), ilk kayıttan okunur.
  // Agent kimliği ad@handle (iam'ın), rol agent'ının token'ından (#174).
  const ids: Record<string, string> = {}
  const ID = (n: string) => ids[n]!
  let me: DevSession
  let ayseId: string, adminName: string, ayseName: string

  const as = (token: string, method: string, path: string, body?: unknown, orgHeader = true) => app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(orgHeader && token !== a1 ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = async (token: string, method: string, path: string, body?: unknown, orgHeader = true) => {
    const r = await as(token, method, path, body, orgHeader)
    return { status: r.status, body: (await r.json()) as Record<string, unknown> }
  }
  const item = async (id: string, token = admin) =>
    ((await (await as(token, 'GET', '/plan.json')).json()) as { items: PlanItem[] }).items.find((i) => i.id === id)!
  const subOf = (token: string) => (JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { sub: string }).sub

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    ayse = (await ayseSession()).token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e kişi ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string; slug: string } }).org
    await as(admin, 'POST', '/people/invitations', { email: 'ayse@dev.localhost', role: 'member' })
    const invs = (await (await as(ayse, 'GET', '/invitations', undefined, false)).json()) as { invitations: Array<{ id: string; org_slug: string }> }
    await as(ayse, 'POST', `/invitations/${invs.invitations.find((i) => i.org_slug === org.slug)!.id}/accept`, undefined, false)
    ayseId = subOf(ayse)
    const members = ((await (await as(admin, 'GET', '/people')).json()) as { members: Array<{ user_id: string; name?: string; email?: string }> }).members
    const nameOf = (id: string) => { const m = members.find((x) => x.user_id === id)!; return m.name || m.email! }
    adminName = nameOf(subOf(admin)); ayseName = nameOf(ayseId)
    await as(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    { const r = await roleAgent(me, org.id, 'a1', { app }); ids['a1'] = r.id; a1 = r.token }
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('sahip e-postayla verilir → referans yazılır, plan ve günlük adı gösterir; bilinmeyen 400; kurulumdaki ad kabul', async () => {
    const r = await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'Ayşe\'nin işi', owner: 'ayse@dev.localhost' })
    expect(r.body).toMatchObject({ id: expect.any(String) })
    const id = r.body.id as string
    const it1 = await item(id)
    expect(it1.owner).toBe(ayseName)
    expect(it1.journal.map((j) => `${j.who}: ${j.what}`)).toEqual([`${adminName}: created`, `${adminName}: assigned to ${ayseName}`])
    expect(it1.journal.every((j) => !/^[0-9a-f]{8}-/.test(j.who))).toBe(true)
    expect((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'x', owner: 'coordinator' })).body).toMatchObject({ error: 'unknown_person' })
    expect((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'x', owner: 'Ayşe K.' })).status).toBe(201)
    // Web görünen adla geri gönderir: sahip değişmez, atama olayı yazılmaz.
    expect((await json(admin, 'PUT', `/items/${id}`, { title: 'Ayşe\'nin işi', owner: ayseName, status: 'planned' })).status).toBe(200)
    expect((await item(id)).journal.filter((j) => j.what.includes('assigned to')).length).toBe(1)
  }, 30_000)

  it('sahibi olan üye işini başlatır; reviewer olmayan üye review ve karar veremez, sahip (owner) verir', async () => {
    const id = ((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'agent işi' })).body as { id: string }).id
    await json(a1, 'POST', `/items/${id}/claim`, {})
    await json(a1, 'POST', `/items/${id}/progress`, { pct: 10 })
    const ap = (await json(a1, 'POST', `/items/${id}/request`, { action: 'prod_config', why: 'deploy' })).body.id as string
    expect((await item(id, ayse)).allowed).toEqual(['comment'])
    expect((await json(ayse, 'POST', `/approvals/${ap}/decide`, { decision: 'ok' })).status).toBe(403)
    expect((await json(admin, 'POST', `/approvals/${ap}/decide`, { decision: 'ok' })).status).toBe(200)
    await json(a1, 'POST', `/items/${id}/finish`, { result: 'done' })
    expect((await json(ayse, 'POST', `/items/${id}/review`, { result: 'accept' })).status).toBe(403)
    expect((await json(admin, 'POST', `/items/${id}/review`, { result: 'accept' })).body).toMatchObject({ status: 'done' })

    const mine = ((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'ayşe başlatır', owner: ayseName })).body as { id: string }).id
    expect((await item(mine, ayse)).allowed).toEqual(['activate', 'cancel', 'close', 'comment', 'add_evidence'])   // sahibi: başlatır, iptal eder, kapatır, kanıt ekler
  }, 30_000)

  it('kişi birleştirme: eski aktör "kişi <id>" görünür; merge sonrası ad ve sahiplik yeni üyenin; yalnız sahip/yönetici', async () => {
    const fb = fbSource(org.id), id = streamIds.workItem(), old = 'user:eski-01'
    await fb.catalog(WorkItem).emit(id, 0, 'WorkItemCreated', { title: 'Eski hesap işi', unit: 'platform', period: `${fy}/Q4`, fiscalYear: fy, dueAt: null, type: 'milestone', goal: null, description: '', evidence: '', pri: 1, project: null, labels: [] }, { actor: old })
    await fb.catalog(WorkItem).emit(id, 1, 'WorkItemAssigned', { owner: old, ownerKind: 'human', reviewer: null }, { actor: old })
    expect(await item(id, ayse)).toMatchObject({ owner: 'person eski-01', journal: [{ who: 'person eski-01' }, { who: 'person eski-01' }], allowed: ['activate', 'comment'] })
    expect((await json(ayse, 'POST', '/person-merges', { from: 'eski-01', to: ayseName })).status).toBe(403)
    expect((await json(admin, 'POST', '/person-merges', { from: 'eski-01', to: 'a1' })).body).toMatchObject({ error: 'invalid_to' })
    expect((await json(admin, 'POST', '/person-merges', { from: ayseId, to: ayseName })).body).toMatchObject({ error: 'same_person' })
    expect((await json(admin, 'POST', '/person-merges', { from: 'eski-01', to: 'yok biri' })).body).toMatchObject({ error: 'unknown_person' })
    expect((await json(admin, 'POST', '/person-merges', { from: 'eski-01', to: ayseName })).body).toEqual({ from: old, to: `user:${ayseId}`, name: ayseName })
    const after = await item(id, ayse)
    expect(after.owner).toBe(ayseName)
    expect(after.journal.map((j) => j.who)).toEqual([ayseName, ayseName])
    expect(after.allowed).toEqual(['activate', 'cancel', 'close', 'comment', 'add_evidence'])   // artık sahibi
    // API token'ıyla (üye listesi gelmez): id ya da user:<id> iam'dan çözülür; yalnız ad (kurulumdaki) üye sayılmaz.
    const bwt = ((await json(admin, 'POST', '/me/tokens', { name: 'merge e2e' })).body as { secret: string }).secret
    expect((await json(bwt, 'POST', '/person-merges', { from: 'eski-02', to: 'Ayşe K.' }, false)).body).toMatchObject({ error: 'invalid_to' })
    expect((await json(bwt, 'POST', '/person-merges', { from: 'eski-02', to: ayseId }, false)).body).toEqual({ from: 'user:eski-02', to: `user:${ayseId}`, name: ayseName })
  }, 30_000)

  it('whoami org erişimi olmasa da actor ve nedeni döner', async () => {
    const r = await app.request('/whoami', { headers: { authorization: `Bearer ${a1}`, 'x-org-id': 'baska-org-yok' } })
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ org: null, role: 'none', actor: `agent:${ID('a1')}`, reason: 'forbidden' })
    expect((await json(a1, 'GET', '/whoami')).body).toMatchObject({ actor: `agent:${ID('a1')}`, role: 'agent' })
  })
})
