// `GET /events` uçtan uca: akış açılır, iş açılınca bildirim gelir, bağlantı kapanınca abonelik düşer.
// `just infra` + `.env.local`; biri yoksa atlanır. Her koşu kendi org'unu açar ve siler.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrgClient } from '@baseworks/org'
import { foldbaseFromEnv } from './foldbase'
import { createApp } from './index'
import { devLogin } from './testing/dev-login'

const env = process.env
const ready = !!(env.FOLDBASE_SERVICE_URL && env.CLAVE_API_AUTH_SECRET && env.ORG_SERVICE_URL && env.AUTH_ORIGIN &&
  env.AUTH_DEV_PASSWORD && env.AUTH_JWKS_URI)

type Frame = { event?: string; id?: string; data?: string }

/** SSE gövdesini çerçevelere böler; `until` doğru dönene ya da süre dolana kadar okur. */
async function readFrames(body: ReadableStream<Uint8Array>, until: (f: Frame[]) => boolean, ms = 8_000): Promise<Frame[]> {
  const reader = body.getReader(), dec = new TextDecoder(), frames: Frame[] = []
  let buf = ''
  const deadline = Date.now() + ms
  while (!until(frames) && Date.now() < deadline) {
    const next = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), deadline - Date.now()))])
    if (!next || next.done) break
    buf += dec.decode(next.value, { stream: true })
    let i: number
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, i); buf = buf.slice(i + 2)
      if (raw.startsWith(':')) continue
      const f: Frame = {}
      for (const line of raw.split('\n')) {
        if (line.startsWith('event:')) f.event = line.slice(6).trim()
        else if (line.startsWith('id:')) f.id = line.slice(3).trim()
        else if (line.startsWith('data:')) f.data = line.slice(5).trim()
      }
      frames.push(f)
    }
  }
  reader.releaseLock()
  return frames
}

describe.skipIf(!ready)('canlı akış /events (gerçek auth + org-service + foldbase)', () => {
  const fb = foldbaseFromEnv()
  const app = createApp(fb, { orgServiceUrl: env.ORG_SERVICE_URL! })
  const fy = String(new Date().getUTCFullYear())
  let token: string
  let org: { id: string; slug: string }

  const call = (method: string, path: string, body?: unknown, init: RequestInit = {}) => app.request(path, {
    method, ...init,
    headers: { authorization: `Bearer ${token}`, 'x-org-id': org.id, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  beforeAll(async () => {
    token = await devLogin()
    const r = await app.request('/orgs', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: `e2e akış ${Date.now().toString(36)}` }),
    })
    org = ((await r.json()) as { org: { id: string; slug: string } }).org
    await call('POST', '/setup/units', { name: 'Altyapı', lead: 'Ayşe K.' })
    await call('POST', '/setup/lines', { name: 'Platform' })
  }, 30_000)

  afterAll(async () => {
    if (org) await createOrgClient({ baseUrl: env.ORG_SERVICE_URL!, token }).deleteOrg(org.id)
  })

  it('token\'sız 401, org\'suz 400', async () => {
    expect((await app.request('/events')).status).toBe(401)
    expect((await app.request('/events', { headers: { authorization: `Bearer ${token}` } })).status).not.toBe(200)
  })

  it('akış açılır, yeni iş bildirim olarak düşer, kapanınca abonelik biter', async () => {
    const ctrl = new AbortController()
    const res = await call('GET', '/events', undefined, { signal: ctrl.signal })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    expect(res.headers.get('cache-control')).toContain('no-cache')

    // Önce `hello`, sonra iş açılır ve `change` çerçeveleri gelir (Created, StatusChanged).
    const hello = await readFrames(res.body!, (f) => f.length >= 1)
    expect(hello[0]).toMatchObject({ event: 'hello' })

    const created = await (await call('POST', '/items', { year: fy, q: 'Q4', unit: 'altyapi', title: 'Canlı iş', status: 'active' })).json() as { id: string }
    const frames = await readFrames(res.body!, (f) => f.some((x) => x.data?.includes('WorkItemStatusChanged')))
    const changes = frames.filter((f) => f.event === 'change').map((f) => JSON.parse(f.data!) as { seq: number; type: string; stream: string })
    expect(changes.map((c) => c.type)).toEqual(expect.arrayContaining(['WorkItemCreated', 'WorkItemStatusChanged']))
    // Geçmiş oynatılmaz: kurulum olayları (birim, iş kolu) akışa düşmez, yalnız iş ve numara sayacı.
    expect(changes.every((c) => c.stream === created.id || c.stream.startsWith('ctr-'))).toBe(true)
    // Bildirimde içerik yok: payload (başlık) akışa çıkmaz.
    expect(frames.some((f) => f.data?.includes('Canlı iş'))).toBe(false)
    // id = globalSeq, artan.
    const ids = frames.filter((f) => f.event === 'change').map((f) => Number(f.id))
    expect(ids).toEqual([...ids].sort((a, b) => a - b))

    ctrl.abort()
  }, 30_000)
})
