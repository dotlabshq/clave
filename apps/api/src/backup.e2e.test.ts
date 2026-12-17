// Org yedeği (ADR-0009) uçtan uca: yedek al, boş org'a geri yükle, plan aynı; dolu org'a ve bozuk dosyaya ret;
// özetin inputs_seq'i yeni sıraya çevrilir. `just infra` + `.env.local`; biri yoksa atlanır. Kendi org'larını açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { Session, Summary } from '@clave/schema'
import type { Backup } from './backup'
import { foldbaseFromEnv } from './foldbase'
import { createApp } from './index'
import { buildPlan } from './plan'
import { devLogin } from './testing/dev-login'

const env = process.env
const ready = !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.ORG_SERVICE_URL && env.AUTH_ORIGIN &&
  env.AUTH_DEV_PASSWORD && env.AUTH_JWKS_URI)

describe.skipIf(!ready)('org yedeği (gerçek auth + org-service + foldbase)', () => {
  const fb = foldbaseFromEnv()
  const app = createApp(fb, { orgServiceUrl: env.ORG_SERVICE_URL! })
  const fy = String(new Date().getUTCFullYear())
  const orgs: string[] = []
  let token: string
  let src: { id: string; slug: string }
  let backup: Backup

  const call = (org: string, method: string, path: string, body?: unknown) => app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, 'x-org-id': org, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = async <T = Record<string, unknown>>(org: string, method: string, path: string, body?: unknown) => {
    const r = await call(org, method, path, body)
    return { status: r.status, headers: r.headers, body: (await r.json()) as T }
  }
  const newOrg = async (name: string, empty = false) => {
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `${name} ${Date.now().toString(36)}`, ...(empty ? { empty: true } : {}) }),
    })
    const org = ((await r.json()) as { org: { id: string; slug: string } }).org
    orgs.push(org.id)
    return org
  }
  // Karşılaştırılan plan: sıra numarası org'a göre değişir, gerisi aynı olmalı. Aynı `now`: günlükteki
  // göreli zaman ("1 sn önce") iki okuma arasında kaymasın.
  const planOf = async (org: string, now: number) => {
    const { commit: _c, ...p } = await buildPlan(fb(org), now)
    return p
  }

  beforeAll(async () => {
    token = await devLogin()
    src = await newOrg('e2e yedek')
    const unit = (await json<{ key: string }>(src.id, 'POST', '/setup/units', { name: 'Ekip', lead: 'Ayşe K.' })).body.key
    const line = (await json<{ key: string }>(src.id, 'POST', '/setup/lines', { name: 'Ürün' })).body.key
    const project = (await json<{ key: string }>(src.id, 'POST', '/setup/projects', { name: 'Atlas', line })).body.key
    const goal = (await json<{ key: string }>(src.id, 'POST', '/setup/goals', { fy, line, title: 'İlk müşteri' })).body.key
    const item = { year: fy, q: 'Q1', unit, owner: 'Ayşe K.' }
    const id = (await json<{ id: string }>(src.id, 'POST', '/items', { ...item, title: 'açık', goal, project })).body.id
    await json(src.id, 'PUT', `/items/${id}`, { status: 'active' })
    await json(src.id, 'POST', '/items', { ...item, title: 'kapalı', goal, status: 'done' })
    // Özet yalnız agent'ın; test doğrudan olay yazar (inputs_seq = o anki son sıra).
    const tenant = fb(src.id)
    const last = (await tenant.readAll({ limit: 10_000 })).at(-1)!.globalSeq
    await tenant.catalog(Summary).emit(`sum-fy/${fy}`, 0, 'SummaryWritten', { node: `fy/${fy}`, text: 'özet', inputs_seq: last, model: 'm' } as never, { actor: 'agent:test' })
    // Agent oturumu olan org da geri yüklenir (#297'ye kadar `unknown event type SessionStarted` ile reddediliyordu).
    await tenant.catalog(Session).emit('ses-e2e', 0, 'SessionStarted', { person: 'user:x', agent: 'test@ada', at: 1 } as never, { actor: 'agent:test@ada', metadata: { person: 'user:x', client: 'e2e' } })
  }, 30_000)

  afterAll(async () => {
    const client = createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token })
    for (const id of orgs) await client.deleteOrg(id).catch(() => {})
  })

  it('yedek: olay dizisi, dosya adı ve org bilgisi', async () => {
    const r = await json<Backup>(src.id, 'GET', '/backup')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-disposition')).toMatch(new RegExp(`attachment; filename="clave-${src.slug}-\\d{4}-\\d{2}-\\d{2}\\.json"`))
    backup = r.body
    expect(backup).toMatchObject({ format: 'clave-backup', version: 1, org: { id: src.id, slug: src.slug } })
    expect(backup.takenBy).toMatch(/^user:/)
    expect(backup.events.map((e) => e.type)).toEqual(expect.arrayContaining(['FiscalYearDefined', 'UnitDefined', 'WorkItemCreated', 'SummaryWritten']))
    expect(backup.lastSeq).toBe(backup.events.at(-1)!.globalSeq)
  })

  it('geri yükleme: boş org\'a, plan aynı, günlük zamanı korunur, inputs_seq yeni sıraya çevrilir', async () => {
    const dst = await newOrg('e2e geri', true)
    expect((await fb(dst.id).readAll({ limit: 1 })).length).toBe(0)
    const r = await json(dst.id, 'POST', '/restore', backup)
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({ events: backup.events.length, from: { id: src.id } })
    const now = Date.now()
    expect(await planOf(dst.id, now)).toEqual(await planOf(src.id, now))

    const log = await fb(dst.id).readAll({ limit: 10_000 })
    expect(log.map((e) => [e.streamId, e.version, e.type])).toEqual(backup.events.map((e) => [e.streamId, e.version, e.type]))
    expect(log[0]!.metadata).toMatchObject({ recordedAt: backup.events[0]!.recordedAt, restoredFrom: { org: src.id, id: backup.events[0]!.id } })
    expect(log.some((e, i) => e.id === backup.events[i]!.id)).toBe(false)
    const sum = log.find((e) => e.type === 'SummaryWritten')!
    expect(sum.payload.inputs_seq).toBe(log[log.indexOf(sum) - 1]!.globalSeq)
  }, 30_000)

  it('dolu org\'a geri yükleme 409, bozuk dosya 400 ve hiçbir şey yazılmaz', async () => {
    expect((await json(src.id, 'POST', '/restore', backup)).body).toMatchObject({ error: 'org_not_empty' })
    const dst = await newOrg('e2e bozuk', true)
    const broken = { ...backup, events: backup.events.map((e, i) => (i === 2 ? { ...e, version: 9 } : e)) }
    const r = await json(dst.id, 'POST', '/restore', broken)
    expect(r.status).toBe(400)
    expect(r.body).toMatchObject({ error: 'invalid_backup', message: expect.stringContaining('3. olay') })
    expect((await json(dst.id, 'POST', '/restore', { format: 'başka' })).body).toMatchObject({ error: 'invalid_backup' })
    expect((await fb(dst.id).readAll({ limit: 1 })).length).toBe(0)
  }, 30_000)

  it('empty org örnek planla açılmaz', async () => {
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'e2e x', empty: true, sample: true }),
    })
    expect(r.status).toBe(400)
  })
})
