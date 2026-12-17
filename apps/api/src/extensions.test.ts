// Eklenti noktası (#285): eklenti yokken her kanca boş işlem; varken ret, ayrıntılı 402, uçlar ve menü.
// org-service'in kabul çağrısı (POST /admission) ES256 servis token'ıyla: audience, çağıran adı ve gövde doğrulanır.
import { describe, expect, it, vi } from 'vitest'
import { Hono, type Context } from 'hono'
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose'
import { defineExtension, type Extension } from '@baseworks/extensions'
import { createApp } from './index'
import { admissionRoutes, baseOf, guard, loadClaveExtensions, menuOf, type Admission, type AdmissionVerifier, type ExtensionServices } from './extensions'

const ISSUER = 'https://realm.test'

async function keys() {
  const { publicKey, privateKey } = await generateKeyPair('ES256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' }
  const verifier: AdmissionVerifier = { keys: createLocalJWKSet({ keys: [jwk] }), issuer: ISSUER, audience: 'clave-api', callers: ['org-service'] }
  const token = (o: { sub?: string; aud?: string } = {}) => new SignJWT({ type: 'service' })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setIssuer(ISSUER).setSubject(o.sub ?? 'org-service')
    .setAudience(o.aud ?? 'clave-api').setIssuedAt().setExpirationTime('5m').sign(privateKey)
  return { verifier, token }
}

const invite = (role = 'member'): Admission => ({
  action: 'invite', org_id: 'org-1', role: role as Admission['role'], from_role: null,
  actor: { user_id: 'u-owner' }, owner: { user_id: 'u-owner', org_ids: ['org-1'] },
  usage: { members: { owner: 1, admin: 0, member: 2, viewer: 0 }, invitations: { owner: 0, admin: 0, member: 1, viewer: 0 } },
})

/** Limitli bir eklenti: kişi koltuğu 3, agent 2. Gördüklerini `seen`'e yazar. */
function limits(seen: unknown[] = []): Extension<ExtensionServices> {
  return defineExtension<ExtensionServices>({
    name: 'limits', version: '0.0.1', description: 'test', api_version: 1,
    setup(host) {
      for (const op of ['invite', 'change_role', 'add_member'] as const) {
        host.before(op, async (ctx) => {
          const a = ctx.services.admission()!
          seen.push(a)
          if (a.role === 'viewer') return
          const people = ['owner', 'admin', 'member'].reduce((n, r) => n + (a.usage?.members[r] ?? 0) + (a.usage?.invitations[r] ?? 0), 0)
          if (people + 1 > 3) {
            ctx.services.detail({ key: 'people', count: people, max: 3, plan: 'free', billing_url: 'https://clave.one/app/settings/billing' })
            throw host.refuse('limit_reached', 'Your plan allows 3 people in this org. Upgrade in Billing.', { status: 402 })
          }
        })
      }
      host.before('register_agent', async (ctx) => {
        seen.push(ctx.services.agentName())
        if ((await ctx.services.agentCount()) + 1 > 2) throw host.refuse('limit_reached', 'Agent limit', { status: 402 })
      })
      host.menu({ id: 'billing', label: 'Billing', href: '/v1/x/limits/portal', placement: 'settings', permission: 'billing.manage' })
      host.route('GET', '/ping', async (ctx, c) => c.json({ org: ctx.org.id, who: ctx.principal.actor }))
    },
  })
}

describe('eklenti yokken', () => {
  it('yüklenen yok; guard ret vermez; menü boş', async () => {
    const exts = await loadClaveExtensions({})
    expect(exts.list()).toEqual([])
    const app = new Hono()
    app.get('/', async (c) => {
      c.set('orgId', 'org-1' as never); c.set('orgRole', 'member' as never); c.set('who', { kind: 'user', userId: 'u1', via: 'session' })
      const base = baseOf(c)
      return c.json({ refused: await guard(exts, 'register_agent', base), menu: await menuOf(exts, base) })
    })
    expect(await (await app.request('/')).json()).toEqual({ refused: null, menu: [] })
  })

  it('kabul: doğrulayıcı yoksa 404, varsa her geçerli çağrıya 204', async () => {
    const { verifier, token } = await keys()
    const exts = await loadClaveExtensions({})
    const post = (app: Hono, t: string) => app.request('/', { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify(invite()) })
    expect((await post(admissionRoutes(exts, null), await token())).status).toBe(404)
    expect((await post(admissionRoutes(exts, verifier), await token())).status).toBe(204)
  })
})

describe('org-service kabulü (POST /admission)', () => {
  const post = (app: Hono, t: string, body: unknown) => app.request('/', { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })

  it('token: yanlış audience 401, başka servis 403, imzasız 401; gövde bozuksa 400', async () => {
    const { verifier, token } = await keys()
    const app = admissionRoutes(await loadClaveExtensions({}, [limits()]), verifier)
    expect((await post(app, await token({ aud: 'clave' }), invite())).status).toBe(401)
    expect((await post(app, await token({ sub: 'iam' }), invite())).status).toBe(403)
    expect((await post(app, 'not-a-jwt', invite())).status).toBe(401)
    expect((await post(app, await token(), { action: 'delete_org' })).status).toBe(400)
  })

  it('gateway üzerinden (X-Forwarded-Prefix) gelen istek 404: geçerli token bile denenmez', async () => {
    const { verifier, token } = await keys()
    const app = admissionRoutes(await loadClaveExtensions({}, [limits()]), verifier)
    const r = await app.request('/', {
      method: 'POST',
      headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json', 'x-forwarded-prefix': '/v1/mcp' },
      body: JSON.stringify(invite()),
    })
    expect(r.status).toBe(404)
  })

  it('limit altında 204; limitte 402 ve ayrıntı; viewer kişi sayılmaz', async () => {
    const { verifier, token } = await keys()
    const seen: unknown[] = []
    const app = admissionRoutes(await loadClaveExtensions({}, [limits(seen)]), verifier)
    const under = { ...invite(), usage: { members: { owner: 1, member: 1 }, invitations: {} } }
    expect((await post(app, await token(), under)).status).toBe(204)
    const r = await post(app, await token(), invite())
    expect(r.status).toBe(402)
    expect(await r.json()).toEqual({
      error: 'limit_reached', message: 'Your plan allows 3 people in this org. Upgrade in Billing.',
      key: 'people', count: 4, max: 3, plan: 'free', billing_url: 'https://clave.one/app/settings/billing',
    })
    expect((await post(app, await token(), invite('viewer'))).status).toBe(204)
    expect(seen[0]).toMatchObject({ action: 'invite', org_id: 'org-1', owner: { user_id: 'u-owner', org_ids: ['org-1'] } })
  })

  it('create_org org id\'siz gelir; o işleme kanca yoksa geçer', async () => {
    const { verifier, token } = await keys()
    const app = admissionRoutes(await loadClaveExtensions({}, [limits()]), verifier)
    const body = { action: 'create_org', org_id: null, role: 'owner', from_role: null, actor: { user_id: 'u1' }, owner: { user_id: 'u1', org_ids: ['o1'] }, usage: null }
    expect((await post(app, await token(), body)).status).toBe(204)
  })
})

describe('istek içinde (org bağlamından sonra)', () => {
  function appWith(exts: Awaited<ReturnType<typeof loadClaveExtensions>>, role = 'owner', agents = 0) {
    const app = new Hono()
    app.use('*', async (c, next) => {
      c.set('orgId', 'org-1' as never); c.set('orgRole', role as never); c.set('who', { kind: 'user', userId: 'u1', via: 'session' })
      await next()
    })
    const facts = () => ({ agentCount: async () => agents })
    app.post('/agent', async (c) => {
      const r = await guard(exts, 'register_agent', baseOf(c, facts()), { agentName: 'software@ada' })
      return r ? c.json(r.body, r.status as 402) : c.json({ ok: true })
    })
    app.get('/menu', async (c) => c.json(await menuOf(exts, baseOf(c, facts()))))
    app.route('/x', exts.routes((c) => baseOf(c as Context, facts())))
    return app
  }

  it('register_agent: altında geçer, limitte 402; eklenti adı görür', async () => {
    const seen: unknown[] = []
    const exts = await loadClaveExtensions({}, [limits(seen)])
    expect((await appWith(exts, 'owner', 1).request('/agent', { method: 'POST' })).status).toBe(200)
    const r = await appWith(exts, 'owner', 2).request('/agent', { method: 'POST' })
    expect(r.status).toBe(402)
    expect(await r.json()).toMatchObject({ error: 'limit_reached', message: 'Agent limit' })
    expect(seen).toEqual(['software@ada', 'software@ada'])
  })

  it('menü yetkiye göre: sahip görür, üye görmez', async () => {
    const exts = await loadClaveExtensions({}, [limits()])
    expect((await (await appWith(exts, 'owner').request('/menu')).json()).map((m: { id: string }) => m.id)).toEqual(['limits:billing'])
    expect(await (await appWith(exts, 'member').request('/menu')).json()).toEqual([])
  })

  it('uçlar /x/<ad>/… altında, org ve çağıranla; GET /x listeler', async () => {
    const exts = await loadClaveExtensions({}, [limits()])
    const app = appWith(exts)
    expect(await (await app.request('/x/limits/ping')).json()).toEqual({ org: 'org-1', who: 'user:u1' })
    expect((await (await app.request('/x')).json()).extensions.map((x: { name: string }) => x.name)).toEqual(['limits'])
  })

  it('APP_EXTENSIONS_REQUIRED: gelmeyen eklenti açılışı durdurur', async () => {
    await expect(loadClaveExtensions({ APP_EXTENSIONS_REQUIRED: 'billing' })).rejects.toThrow(/billing/)
  })
})

describe('/admission uygulamanın içinde', () => {
  it('kişi doğrulamasının dışında: org-service token\'ıyla gerçek 402 (önek ya da kimlik katmanı onu 401\'e çevirmez)', async () => {
    const { verifier, token } = await keys()
    const unreachable = () => { throw new Error('foldbase\'e gidilmez') }
    const app = createApp(unreachable as never, { orgServiceUrl: 'http://127.0.0.1:9', extensions: await loadClaveExtensions({}, [limits()]), admission: verifier })
    const r = await app.request('/admission', { method: 'POST', headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' }, body: JSON.stringify(invite()) })
    expect(r.status).toBe(402)
  })

  it('reddedilen token loglanır (sessiz 401 limit yok demektir), token\'ın kendisi asla', async () => {
    const { verifier, token } = await keys()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const app = admissionRoutes(await loadClaveExtensions({}, [limits()]), verifier)
      const bad = await token({ aud: 'clave' })
      await app.request('/', { method: 'POST', headers: { authorization: `Bearer ${bad}` }, body: '{}' })
      await app.request('/', { method: 'POST', headers: { authorization: `Bearer ${await token({ sub: 'iam' })}` }, body: '{}' })
      const lines = warn.mock.calls.map((c) => String(c[0]))
      expect(lines[0]).toMatch(/admission refused a token .*plan limits are not applied/)
      expect(lines[1]).toMatch(/admission refused caller iam/)
      expect(lines.join('\n')).not.toContain(bad)
    } finally {
      warn.mockRestore()
    }
  })
})
