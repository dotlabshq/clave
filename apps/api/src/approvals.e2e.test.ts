// İstekler uçtan uca (ADR-0010): agent onay ister → iş lease'siz bekler, ilerleme 409 → insan karar verir (ok: devam,
// reject: lidere döner); soru → cevap → devam; Class C istek açmaz; agent karar veremez; bekleyen işin durumu PUT'la
// değişmez; plan.json `allowed` ve `requests`. `just realm-test` (yerel realm); yoksa atlanır. Kendi org'unu açar ve siler.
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

type PlanItem = { id: string; owner: string; status: string; allowed: string[]; agent?: { state: string }; journal: Array<{ who: string; what: string }> }
type Request = { id: string; item: string; kind: string; cls: string; open: boolean; proposal: { action: string; plan: string[] }; decision?: string; answer?: string }

describe.skipIf(!ready)('istekler: onay, soru, karar (ADR-0010)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  let admin: string, a1: string, org: { id: string }
  // Agent kimliği ad@handle: handle kaydeden kişinin (admin), ilk kayıttan okunur.
  // Agent kimliği ad@handle (iam'ın), rol agent'ının token'ından (#174).
  const ids: Record<string, string> = {}
  const ID = (n: string) => ids[n]!
  let me: DevSession

  const as = (token: string, method: string, path: string, body?: unknown) => app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(token === admin ? { 'x-org-id': org.id } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = async (token: string, method: string, path: string, body?: unknown) => {
    const r = await as(token, method, path, body)
    return { status: r.status, body: (await r.json()) as Record<string, unknown> }
  }
  const plan = async (token = admin) => (await (await as(token, 'GET', '/plan.json')).json()) as { items: PlanItem[]; requests: Request[] }
  // Tam günlükle (ADR-0017): plan.json işin yalnız son satırlarını taşır.
  const item = async (id: string, token = admin) => {
    const r = await as(token, 'GET', `/items/${id}`)
    return (r.status === 404 ? undefined : ((await r.json()) as { item: PlanItem }).item)!
  }
  const held = async () => {
    const id = ((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'İş' })).body as { id: string }).id
    expect((await json(a1, 'POST', `/items/${id}/claim`, {})).status).toBe(201)
    await json(a1, 'POST', `/items/${id}/progress`, { pct: 10, note: 'başladı' })
    return id
  }

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e istek ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string } }).org
    await as(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    { const r = await roleAgent(me, org.id, 'a1', { app }); ids['a1'] = r.id; a1 = r.token }
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('Class A onay: iş bekler, not ve kanıt yazılır, agent karar veremez; ok → lease ile devam, karar günlükte', async () => {
    const id = await held()
    expect((await item(id, a1)).allowed).toEqual(['progress', 'request_approval', 'ask', 'finish', 'comment', 'add_evidence'])
    const r = await json(a1, 'POST', `/items/${id}/request`, {
      action: 'prod_config', why: 'flect deploy', summary: 'api 0.3.8 deploy', plan: ['imaj', 'deploy'], risks: ['1 dk 502'], needs: ['onay'],
    })
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({ cls: 'A', opened: true, assignee: 'Ayşe K.' })
    const ap = r.body.id as string
    expect((await item(id, a1))).toMatchObject({ agent: { state: 'waiting_approval' }, allowed: ['progress', 'comment', 'add_evidence'] })
    // Beklerken (#64): not ve kanıt yazılır, durum waiting kalır, lease donuk (yanıt değişmez); bitirme ve yeni istek 409 waiting.
    const frozen = (await json(a1, 'POST', `/items/${id}/progress`, { pct: 50, note: 'onay beklerken hazırlık' })).body
    expect(frozen).toMatchObject({ pct: 50, waiting: 'waiting_approval' })
    expect((await json(a1, 'POST', `/items/${id}/evidence`, { kind: 'commit', ref: 'c0ffee' })).status).toBe(201)
    expect((await json(a1, 'POST', `/items/${id}/finish`, { result: 'done' })).body).toMatchObject({ error: 'waiting' })
    expect((await json(a1, 'POST', `/items/${id}/request`, { action: 'delete', why: 'ikinci' })).body).toMatchObject({ error: 'waiting' })
    expect(await item(id)).toMatchObject({ agent: { state: 'waiting_approval', progress: 50, log: expect.arrayContaining(['onay beklerken hazırlık']) } })
    expect((await item(id)).journal.map((j) => j.what)).toContain('progress 50% (while waiting): onay beklerken hazırlık')
    expect((await json(a1, 'POST', `/approvals/${ap}/decide`, { decision: 'ok' })).status).toBe(403)
    // Agent'ın inbox'ı (ADR-0013 faz 2) yalnız ona sorulmuş soruları gösterir; onay istekleri orada yok.
    expect((await json(a1, 'GET', '/inbox')).body).toEqual({ requests: [], reviews: [] })

    const inbox = (await json(admin, 'GET', '/inbox')).body as { requests: Request[]; reviews: unknown[] }
    expect(inbox.requests.find((x) => x.id === ap)).toMatchObject({ item: id, kind: 'approval', cls: 'A', open: true, proposal: { action: 'prod_config', plan: ['imaj', 'deploy'] } })
    expect((await item(id)).allowed).toEqual(['decide', 'release', 'comment', 'add_evidence'])

    const d = await json(admin, 'POST', `/approvals/${ap}/decide`, { decision: 'ok', note: 'git' })
    expect(d.body).toMatchObject({ decision: 'ok', state: 'running' })
    expect(Number(d.body.leaseUntil)).toBeGreaterThan(Date.now())
    const after = await item(id)
    expect(after.agent?.state).toBe('running')
    expect(after.journal.map((j) => j.what)).toEqual(expect.arrayContaining(['asked for approval (Class A): flect deploy', 'resumed: git']))
    expect((await json(a1, 'POST', `/items/${id}/progress`, { pct: 60 })).status).toBe(200)
    expect((await plan()).requests.find((x) => x.id === ap)).toMatchObject({ open: false, decision: 'ok' })
    expect((await json(admin, 'POST', `/approvals/${ap}/decide`, { decision: 'ok' })).body).toMatchObject({ error: 'decided' })
  }, 30_000)

  it('Class C istek açmaz; reject not ister ve işi lidere döndürür', async () => {
    const id = await held()
    expect((await json(a1, 'POST', `/items/${id}/request`, { why: 'küçük düzeltme', confidence: 0.9 })).body).toMatchObject({ cls: 'C', opened: false })
    expect((await item(id)).agent?.state).toBe('running')
    const ap = (await json(a1, 'POST', `/items/${id}/request`, { why: 'emin değilim', confidence: 0.3 })).body.id as string
    expect((await json(admin, 'POST', `/approvals/${ap}/decide`, { decision: 'reject' })).status).toBe(400)
    expect((await json(admin, 'POST', `/approvals/${ap}/decide`, { decision: 'reject', note: 'böyle değil' })).body).toMatchObject({ state: 'failed', owner: 'Ayşe K.' })
    expect(await item(id)).toMatchObject({ status: 'planned', owner: 'Ayşe K.', agent: { state: 'failed' } })
  }, 30_000)

  it('soru: iş cevabı bekler; decide ile kapanmaz; cevap agent\'ı sürdürür ve günlüğe düşer', async () => {
    const id = await held()
    const ap = (await json(a1, 'POST', `/items/${id}/ask`, { question: 'NULL mı 0 mı?', options: ['NULL', '0'] })).body.id as string
    expect((await item(id))).toMatchObject({ agent: { state: 'waiting_input' }, allowed: ['answer', 'release', 'comment', 'add_evidence'] })
    expect((await json(admin, 'POST', `/approvals/${ap}/decide`, { decision: 'ok' })).body).toMatchObject({ error: 'is_question' })
    expect((await json(admin, 'POST', `/approvals/${ap}/answer`, { answer: 'NULL' })).body).toMatchObject({ state: 'running' })
    const j = (await item(id)).journal.map((x) => x.what)
    expect(j).toEqual(expect.arrayContaining(['asked a question: NULL mı 0 mı?', 'resumed: NULL']))
    expect((await plan()).requests.find((x) => x.id === ap)).toMatchObject({ kind: 'question', open: false, answer: 'NULL' })
  }, 30_000)

  it('durum değişikliği tablodan geçer: bekleyen iş PUT ile değişmez; sahip insan işini kapatır', async () => {
    const id = await held()
    await json(a1, 'POST', `/items/${id}/ask`, { question: 'soru' })
    expect((await json(admin, 'PUT', `/items/${id}`, { title: 'İş', status: 'done' })).body).toMatchObject({ error: 'waiting' })
    const human = ((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'İnsan işi', status: 'active' })).body as { id: string }).id
    expect((await item(human)).allowed).toEqual(['plan', 'cancel', 'close', 'comment', 'add_evidence'])
    expect((await json(admin, 'PUT', `/items/${human}`, { title: 'İnsan işi', status: 'done' })).status).toBe(200)
    expect((await item(human))).toMatchObject({ status: 'done', allowed: ['reopen', 'comment'] })
  }, 30_000)

  it('#273: lidersiz birimde soru kimseye atanmaz; owner/admin işi serbest bırakır, istek geri çekilir, iş açık kalır', async () => {
    await as(admin, 'POST', '/setup/units', { name: 'Bare' })
    const id = ((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'bare', title: 'Lidersiz iş' })).body as { id: string }).id
    expect((await json(a1, 'POST', `/items/${id}/claim`, {})).status).toBe(201)
    const asked = await json(a1, 'POST', `/items/${id}/ask`, { question: 'kime soruyorum?' })
    expect(asked.body).toMatchObject({ opened: true, assignee: '' })
    const ap = asked.body.id as string
    // Atanan yok ama admin'in inbox'ında ve işin allowed'ında cevap da serbest bırakma da var.
    expect((await json(admin, 'GET', '/inbox')).body.requests).toEqual(expect.arrayContaining([expect.objectContaining({ id: ap, assignee: '' })]))
    expect((await item(id)).allowed).toEqual(['answer', 'release', 'comment', 'add_evidence'])
    expect((await json(a1, 'POST', `/items/${id}/release`, {})).status).toBe(403)

    const r = await json(admin, 'POST', `/items/${id}/release`, { reason: 'agent gitti' })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ released: true, from: 'waiting_input', withdrawn: ap, status: 'active' })
    const after = await item(id)
    expect(after.agent).toBeUndefined()
    expect(after.allowed).toEqual(expect.arrayContaining(['cancel', 'close']))
    expect(after.journal.map((j) => j.what).some((w) => w.startsWith('released by') && w.endsWith(': agent gitti'))).toBe(true)
    expect((await plan()).requests.find((x) => x.id === ap)).toMatchObject({ open: false, decision: 'reject' })
    expect((await json(admin, 'POST', `/approvals/${ap}/answer`, { answer: 'geç' })).body).toMatchObject({ error: 'decided' })
    // İkinci serbest bırakma bekleyen iş yok: 409; agent işi yeniden çekebilir, insan kapatabilir.
    expect((await json(admin, 'POST', `/items/${id}/release`, {})).status).toBe(409)
    expect((await json(a1, 'POST', `/items/${id}/claim`, {})).status).toBe(201)
  }, 30_000)
})
