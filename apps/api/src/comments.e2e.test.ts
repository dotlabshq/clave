// Yorum, yapılı kanıt ve `via` uçtan uca (ADR-0010 faz 4): insan ve agent yorum yazar (kapalı işte de), kanıt yalnız
// işle ilişkisi olandan ve açık işe, iş başına en çok 20; plan.json günlük + evidenceItems + via; MCP araçları aynı
// yolu kullanır. `just realm-test` (yerel realm); yoksa atlanır. Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { EVIDENCE_MAX, NOTE_MAX } from '@clave/schema'
import { foldbaseFromEnv } from './foldbase'
import { servicesFromEnv } from './iam'
import { createApp } from './index'
import { roleAgent } from './testing/agents'
import { devSession, type DevSession } from './testing/dev-login'

const env = process.env
const services = servicesFromEnv()
const ready = !!services && !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.AUTH_ORIGIN && env.AUTH_DEV_PASSWORD)

type Entry = { who: string; what: string; when: string; via?: string }
type PlanItem = { id: string; status: string; allowed: string[]; agent?: { state: string }; journal: Entry[]; evidenceItems: Array<{ kind: string; ref: string; note: string; who: string; via?: string }> }

describe.skipIf(!ready)('yorum, kanıt, via (ADR-0010 faz 4)', () => {
  const app = createApp(foldbaseFromEnv(), { orgServiceUrl: env.ORG_SERVICE_URL!, services })
  const fy = String(new Date().getUTCFullYear())
  let admin: string, a1: string, a2: string, org: { id: string }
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
  // Tam günlük ve kanıt iş ayrıntısında (ADR-0017); plan.json yalnız son satırları taşır.
  const item = async (id: string, token = admin) =>
    ((await (await as(token, 'GET', `/items/${id}`)).json()) as { item: PlanItem }).item
  const newItem = async () => ((await json(admin, 'POST', '/items', { year: fy, q: 'Q4', unit: 'platform', title: 'İş' })).body as { id: string }).id

  beforeAll(async () => {
    me = await devSession(); admin = me.token
    org = ((await (await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e yorum ${Date.now().toString(36)}` }),
    })).json()) as { org: { id: string } }).org
    await as(admin, 'POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })
    { const r = await roleAgent(me, org.id, 'a1', { app }); ids['a1'] = r.id; a1 = r.token }
    { const r = await roleAgent(me, org.id, 'a2', { app }); ids['a2'] = r.id; a2 = r.token }
  }, 30_000)
  afterAll(async () => { if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token: admin }).deleteOrg(org.id) })

  it('comment: insan ve agent yazar, günlükte via ile; boş yorum 400; kapalı işte de yazılır', async () => {
    const id = await newItem()
    expect((await json(a1, 'POST', `/items/${id}/comment`, { text: 'Bakıyorum', via: 'claude-code' })).status).toBe(201)
    expect((await json(admin, 'POST', `/items/${id}/comment`, { text: 'Önce testi yaz' })).status).toBe(201)
    expect((await json(admin, 'POST', `/items/${id}/comment`, { text: '' })).body).toMatchObject({ error: 'invalid_text' })
    expect((await json(admin, 'POST', `/items/${id}/comment`, { text: 'x', via: 'y'.repeat(61) })).body).toMatchObject({ error: 'invalid_via' })
    const j = (await item(id)).journal.filter((e) => e.what.startsWith('comment'))
    expect(j).toEqual([
      expect.objectContaining({ who: ID('a1'), what: 'comment: Bakıyorum', via: 'claude-code' }),
      expect.objectContaining({ what: 'comment: Önce testi yaz' }),
    ])
    expect(j[1]).not.toHaveProperty('via')
    await json(admin, 'PUT', `/items/${id}`, { title: 'İş', status: 'done' })
    expect((await item(id)).allowed).toEqual(['reopen', 'comment'])
    expect((await json(a2, 'POST', `/items/${id}/comment`, { text: 'Kapandıktan sonra' })).status).toBe(201)
  }, 30_000)

  it('kanıt: tutan agent ekler, başka agent 403, kapalı iş 409; evidenceItems ve günlük; sınır 20', async () => {
    const id = await newItem()
    expect((await json(a1, 'POST', `/items/${id}/claim`, { via: 'claude-code' })).status).toBe(201)
    expect((await json(a2, 'POST', `/items/${id}/evidence`, { kind: 'commit', ref: 'abc123' })).status).toBe(403)
    expect((await json(a1, 'POST', `/items/${id}/evidence`, { kind: 'tarball', ref: 'x' })).body).toMatchObject({ error: 'invalid_kind' })
    expect((await json(a1, 'POST', `/items/${id}/evidence`, { kind: 'commit', ref: '' })).body).toMatchObject({ error: 'invalid_ref' })
    expect((await json(a1, 'POST', `/items/${id}/evidence`, { kind: 'url', ref: 'x', note: 'n'.repeat(NOTE_MAX + 1) })).body).toMatchObject({ error: 'invalid_note' })
    expect((await json(a1, 'POST', `/items/${id}/evidence`, { kind: 'commit', ref: 'abc123', note: 'faz 4', via: 'claude-code' })).body).toEqual({ id, count: 1 })
    expect((await json(admin, 'POST', `/items/${id}/evidence`, { kind: 'pr', ref: 'https://github.com/x/y/pull/7' })).body).toEqual({ id, count: 2 })
    await json(a1, 'POST', `/items/${id}/progress`, { pct: 50, note: 'yarı', via: 'claude-code' })
    const it1 = await item(id)
    expect(it1.evidenceItems).toEqual([
      { kind: 'commit', ref: 'abc123', note: 'faz 4', who: ID('a1'), when: expect.any(String), at: expect.any(String), via: 'claude-code', by: expect.objectContaining({ person: expect.any(String) }) },
      { kind: 'pr', ref: 'https://github.com/x/y/pull/7', note: '', who: expect.any(String), when: expect.any(String), at: expect.any(String) },
    ])
    expect(it1.journal.map((e) => e.what)).toEqual(expect.arrayContaining(['added evidence (commit): abc123 — faz 4', 'added evidence (pr): https://github.com/x/y/pull/7']))
    expect(it1.journal.filter((e) => e.via === 'claude-code').map((e) => e.what)).toEqual(expect.arrayContaining([expect.stringMatching(/^claimed/), 'progress 50%: yarı']))

    for (let n = 3; n <= EVIDENCE_MAX; n++) expect((await json(a1, 'POST', `/items/${id}/evidence`, { kind: 'test', ref: `t${n}` })).body).toEqual({ id, count: n })
    expect((await json(a1, 'POST', `/items/${id}/evidence`, { kind: 'test', ref: 'fazla' })).body).toMatchObject({ error: 'evidence_limit' })
    expect((await item(id)).evidenceItems.length).toBe(EVIDENCE_MAX)

    await json(a1, 'POST', `/items/${id}/finish`, { result: 'done', evidence: 'özet', via: 'claude-code' })
    expect((await item(id)).journal.find((e) => e.what.startsWith('asked for review'))).toMatchObject({ via: 'claude-code' })
    await json(admin, 'POST', `/items/${id}/review`, { result: 'accept' })
    expect((await json(admin, 'POST', `/items/${id}/evidence`, { kind: 'url', ref: 'https://x' })).body).toMatchObject({ error: 'closed' })
  }, 60_000)
})
