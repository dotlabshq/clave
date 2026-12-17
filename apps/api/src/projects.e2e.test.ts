// Sub-project (ADR-0012) uçtan uca: parent derinliği 2, kendine parent yok, düzenlemede parent korunur,
// sub-project'i olan project arşivlenmez, parent arşivdeyken sub-project geri alınmaz, iş kolu parent'tan.
// `just infra` + `.env.local`; biri yoksa atlanır. Kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { createApp } from './index'
import { devLogin } from './testing/dev-login'

const env = process.env
const ready = !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.ORG_SERVICE_URL && env.AUTH_ORIGIN &&
  env.AUTH_DEV_PASSWORD && env.AUTH_JWKS_URI)

type Plan = { projects: Array<{ id: string; parent?: string; line: string | null; archived?: true }> }

describe.skipIf(!ready)('sub-project (ADR-0012)', () => {
  const fb = foldbaseFromEnv()
  const app = createApp(fb, { orgServiceUrl: env.ORG_SERVICE_URL! })
  let token: string
  let org: { id: string; slug: string }
  let line: string, base: string, fold: string, other: string

  const json = async <T = Record<string, unknown>>(method: string, path: string, body?: unknown) => {
    const r = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'x-org-id': org.id, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: r.status, body: (await r.json()) as T }
  }
  // plan.json'da parent yalnız sub-project'te (eklemeli alan); top-level için null'a çevrilir.
  const project = async (key: string) => {
    const p = (await json<Plan>('GET', '/plan.json')).body.projects.find((x) => x.id === key)
    return p && { ...p, parent: p.parent ?? null }
  }

  beforeAll(async () => {
    token = await devLogin()
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e sub-project ${Date.now().toString(36)}` }),
    })
    org = ((await r.json()) as { org: { id: string; slug: string } }).org
    line = (await json<{ key: string }>('POST', '/setup/lines', { name: 'Platform' })).body.key
    base = (await json<{ key: string }>('POST', '/setup/projects', { name: 'Baseworks', line })).body.key
    other = (await json<{ key: string }>('POST', '/setup/projects', { name: 'Other' })).body.key
  }, 30_000)

  afterAll(async () => {
    if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token }).deleteOrg(org.id)
  })

  it('sub-project açılır, plan.json parent taşır; düzenlemede parent gönderilmezse kalır', async () => {
    const r = await json<{ key: string }>('POST', '/setup/projects', { name: 'Foldbase', parent: base })
    expect(r.status).toBe(201)
    fold = r.body.key
    expect(await project(fold)).toMatchObject({ parent: base })
    expect((await json('PUT', `/setup/projects/${fold}`, { name: 'Foldbase DB' })).status).toBe(200)
    expect(await project(fold)).toMatchObject({ parent: base })
    expect(await project(base)).toMatchObject({ parent: null })
  })

  it('derinlik 2: sub-project parent olamaz, sub-project\'i olan project parent alamaz, kendine parent yok', async () => {
    expect((await json('POST', '/setup/projects', { name: 'Deep', parent: fold })).body).toMatchObject({ error: 'invalid_parent' })
    expect((await json('PUT', `/setup/projects/${base}`, { name: 'Baseworks', parent: other })).body).toMatchObject({ error: 'invalid_parent' })
    expect((await json('PUT', `/setup/projects/${other}`, { name: 'Other', parent: other })).body).toMatchObject({ error: 'invalid_parent' })
    expect((await json('POST', '/setup/projects', { name: 'Ghost', parent: 'no-such' })).body).toMatchObject({ error: 'invalid_parent' })
  })

  it('arşiv: sub-project\'i olan project arşivlenmez; parent arşivdeyken sub-project geri alınmaz', async () => {
    expect((await json('POST', `/setup/projects/${base}/archive`)).body).toMatchObject({ error: 'has_dependents' })
    expect((await json('POST', `/setup/projects/${fold}/archive`)).status).toBe(200)
    expect((await json('POST', `/setup/projects/${base}/archive`)).status).toBe(200)
    expect((await json('POST', `/setup/projects/${fold}/restore`)).body).toMatchObject({ error: 'parent_archived' })
    expect((await json('POST', `/setup/projects/${base}/restore`)).status).toBe(200)
    expect((await json('POST', `/setup/projects/${fold}/restore`)).status).toBe(200)
  })

  it('boş parent sub-project\'i top-level yapar', async () => {
    expect((await json('PUT', `/setup/projects/${fold}`, { name: 'Foldbase DB', parent: '' })).status).toBe(200)
    expect(await project(fold)).toMatchObject({ parent: null })
  })
})
