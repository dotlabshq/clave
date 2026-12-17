// Scoped label (ADR-0012) uçtan uca: registry (tanım, düzenleme, arşiv), işte label (oluştururken ve PUT), scope kuralı,
// plan.json'da registry ve işin label'ları, günlük satırı. `just infra` + `.env.local`; biri yoksa atlanır.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { createApp } from './index'
import { devLogin } from './testing/dev-login'

const env = process.env
const ready = !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.ORG_SERVICE_URL && env.AUTH_ORIGIN &&
  env.AUTH_DEV_PASSWORD && env.AUTH_JWKS_URI)

type Plan = {
  labels: Array<{ id: string; color: string; archived?: true }>
  items: Array<{ id: string; labels: string[]; journal: Array<{ what: string }> }>
}

describe.skipIf(!ready)('scoped label (ADR-0012)', () => {
  const fb = foldbaseFromEnv()
  const app = createApp(fb, { orgServiceUrl: env.ORG_SERVICE_URL! })
  const fy = String(new Date().getUTCFullYear())
  let token: string
  let org: { id: string; slug: string }
  let unit: string, item: string

  const json = async <T = Record<string, unknown>>(method: string, path: string, body?: unknown) => {
    const r = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'x-org-id': org.id, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: r.status, body: (await r.json()) as T }
  }
  const plan = async () => (await json<Plan>('GET', '/plan.json')).body
  const labelsOf = async (id: string) => (await plan()).items.find((i) => i.id === id)!.labels

  beforeAll(async () => {
    token = await devLogin()
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e labels ${Date.now().toString(36)}` }),
    })
    org = ((await r.json()) as { org: { id: string; slug: string } }).org
    unit = (await json<{ key: string }>('POST', '/setup/units', { name: 'Platform', lead: 'Ayşe K.' })).body.key
    for (const key of ['kind::bug', 'kind::incident', 'area::billing', 'urgent']) {
      expect((await json('POST', '/labels', { key, color: '#AA3300' })).status).toBe(201)
    }
  }, 30_000)

  afterAll(async () => {
    if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token }).deleteOrg(org.id)
  })

  it('registry: biçim, tekrar, düzenleme; plan.json\'da registry', async () => {
    expect((await json('POST', '/labels', { key: 'Kind:Bug' })).body).toMatchObject({ error: 'invalid_key' })
    expect((await json('POST', '/labels', { key: 'kind::bug' })).body).toMatchObject({ error: 'exists' })
    expect((await json('POST', '/labels', { key: 'x', color: 'red' })).body).toMatchObject({ error: 'invalid_color' })
    expect((await json('PUT', `/labels/${encodeURIComponent('urgent')}`, { color: '#00ff00', description: 'Do it today' })).status).toBe(200)
    expect((await plan()).labels).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'urgent', color: '#00ff00' }), expect.objectContaining({ id: 'kind::bug', color: '#aa3300' }),
    ]))
  })

  it('iş oluştururken label; tanımsız ve aynı scope\'tan iki label 400', async () => {
    const base = { year: fy, q: 'Q1', unit, title: 'webhook' }
    expect((await json('POST', '/items', { ...base, labels: ['kind::nope'] })).body).toMatchObject({ error: 'unknown_label' })
    expect((await json('POST', '/items', { ...base, labels: ['kind::bug', 'kind::incident'] })).body).toMatchObject({ error: 'label_scope_conflict' })
    item = (await json<{ id: string }>('POST', '/items', { ...base, labels: ['kind::bug', 'area::billing'] })).body.id
    expect(await labelsOf(item)).toEqual(['area::billing', 'kind::bug'])
  })

  it('PUT labels: scope\'lu yenisi eskisini düşürür, remove, günlük satırı', async () => {
    const r = await json<{ labels: string[] }>('PUT', `/items/${item}/labels`, { add: ['kind::incident', 'urgent'], remove: ['area::billing'] })
    expect(r.body.labels).toEqual(['kind::incident', 'urgent'])
    const p = await plan(), it = p.items.find((i) => i.id === item)!
    expect(it.labels).toEqual(['kind::incident', 'urgent'])
    expect(it.journal.map((j) => j.what)).toContain('labels: kind::incident, urgent')
  })

  it('arşivli label yeni işe konmaz, taşıyan işte kalır; geri alınınca yeniden kullanılır', async () => {
    expect((await json('POST', `/labels/${encodeURIComponent('urgent')}/archive`)).status).toBe(200)
    expect((await json('POST', '/items', { year: fy, q: 'Q1', unit, title: 'b', labels: ['urgent'] })).body).toMatchObject({ error: 'archived' })
    expect(await labelsOf(item)).toContain('urgent')
    expect((await json('POST', `/labels/${encodeURIComponent('urgent')}/restore`)).status).toBe(200)
    expect((await json('POST', '/items', { year: fy, q: 'Q1', unit, title: 'c', labels: ['urgent'] })).status).toBe(201)
  })

  it('başlangıç seti (#144): yalnız eksikler eklenir, var olan ve arşivli dokunulmaz; ikinci çağrı boş; area isteğe bağlı', async () => {
    const defs = (await json<{ labels: Array<{ key: string }>; area: Array<{ key: string }> }>('GET', '/labels/defaults')).body
    expect(defs.labels).toHaveLength(12)
    expect(defs.area.map((l) => l.key)).toEqual(['area::api', 'area::web', 'area::infra'])
    expect((await json('POST', `/labels/${encodeURIComponent('kind::incident')}/archive`)).status).toBe(200)
    // Bu org'da kind::bug, kind::incident (arşivli) ve urgent (#00ff00) zaten var.
    const first = await json<{ added: string[]; skipped: number }>('POST', '/labels/defaults', {})
    expect(first.status).toBe(200)
    expect(first.body.added).toHaveLength(9)
    expect(first.body).toMatchObject({ skipped: 3 })
    expect(first.body.added).not.toEqual(expect.arrayContaining(['kind::bug', 'kind::incident', 'urgent']))
    const reg = (await json<Array<{ key: string; color: string; archived: boolean }>>('GET', '/labels')).body
    expect(reg.find((l) => l.key === 'kind::incident')).toMatchObject({ archived: true })
    expect(reg.find((l) => l.key === 'urgent')).toMatchObject({ color: '#00ff00' })
    expect(reg.find((l) => l.key === 'env::prod')).toMatchObject({ color: '#c0392b', archived: false })
    expect((await json('POST', '/labels/defaults', {})).body).toEqual({ added: [], skipped: 12 })
    expect((await json('POST', '/labels/defaults', { area: true })).body).toEqual({ added: ['area::api', 'area::web', 'area::infra'], skipped: 12 })
  })
})
