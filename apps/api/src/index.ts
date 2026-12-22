// clave-api — Hono BFF (ADR-0004). foldbase'e tek yazan/okuyan katman.
// Açılışta projeksiyon ve policy tanımlarını kaydeder (idempotent), sonra dinler.
//   PORT (yerelde 3002), FOLDBASE_SERVICE_URL, AUTH_URL + CLAVE_API_AUTH_SECRET (foldbase token auth'tan)
//   AUTH_JWKS_URI / AUTH_ISSUER / AUTH_AUDIENCE — realm'in auth-service'i (@baseworks/auth)
//   ORG_SERVICE_URL — grubun org-service'i (@baseworks/org): org'lar, roller, PDP
//
// Kimlik: /healthz dışındaki her yol `Authorization: Bearer` ister; token yalnız auth-service'in
// ES256 anahtarıyla doğrulanır (JWKS). JWT_SECRET (HS256) bilerek verilmez: paylaşılan secret'ı
// tutan herkes token basabilirdi.
//
// Org: token'da org ve rol yok (baseworks ADR-042). İstemci `X-Org-Id` gönderir (id, slug ya da kısa
// id); requireOrg onu PDP'ye sorar ve kanonik org id'sini verir. foldbase tenant'ı o id'dir. Service
// token'ları şimdilik kabul edilmez: requireOrg onlarda üyeliği kontrol etmez.
import { Hono, type Context, type Next } from 'hono'
import { logger } from 'hono/logger'
import { ServiceTokenError } from '@baseworks/auth/service-token'
import { FoldBaseError } from '@baseworks/foldbase'
import { createIamClient, IamError } from '@baseworks/iam'
import { agentIdOfStream } from '@clave/schema'
import { createOrgClient, OrgError } from '@baseworks/org'
import { resolveOrgContext } from '@baseworks/org/hono'
import { BOOT_TENANT, type FoldBaseSource } from './foldbase'
import { buildPlan, planForActor, planForRole } from './plan'
import { findItem } from './refs'
import { seed, type Mock } from './seed'
import { agentRoutes, myTokenRoutes, readWorker, startAgentSession, type SessionStart } from './agents'
import { backupRoutes } from './backup'
import { actorCtx, approvalRoutes } from './approvals'
import { emailOf, isUserRef, makeResolver, peopleOf, type Resolver } from './people-refs'
import { currentWorker, withOrigin } from './origin'
import { readSetup } from './setup'
import { claimRoutes, expireLeases } from './claims'
import { commentRoutes } from './comments'
import { EventHub, eventRoutes } from './events'
import { linkRoutes } from './links'
import { labelRoutes } from './labels'
import { activeFreezes, projectSettingsRoutes, readProjectSettings } from './project-settings'
import { goalMeasureRoutes } from './goal-measure'
import { memoryRoutes } from './memory'
import { iamRead, type Services } from './iam'
import { itemRoutes } from './items'
import { isMcpPath, liveSession, mountMcp, type McpConfig } from './mcp'
import { myInvitationRoutes, peopleRoutes } from './people'
import { mergeRoutes } from './person-merge'
import { actorOf, authenticate, maySetUp, realmTokenOf, sessionOnly } from './principal'
import { Invalid, ensureFiscalYear, setupRoutes } from './setup'
import { slugify } from './slug'
import { summaryRoutes } from './summaries'
import { admissionRoutes, baseOf, emit as emitExt, menuOf, type AdmissionVerifier, type ClaveExtensions, type RequestFacts } from './extensions'

export { slugify }

/** Hata bir üst servisten mi: hangisi ve HTTP durumu (istemciye yalnız bu gider). */
function upstreamOf(err: unknown): { upstream: string; status: number } | null {
  if (err instanceof IamError) return { upstream: 'iam', status: err.status }
  if (err instanceof OrgError) return { upstream: 'org', status: err.status }
  if (err instanceof FoldBaseError) return { upstream: 'foldbase', status: err.status }
  if (err instanceof ServiceTokenError) return { upstream: 'auth', status: err.status }
  // fetch'in ağ hatası (bağlantı reddi, sıfırlama, DNS): hangi servis olduğu mesajda değil, log'da.
  if (err instanceof TypeError && /fetch failed/i.test(err.message)) return { upstream: 'network', status: 0 }
  return null
}

export interface AppOptions {
  /** org-service taban adresi (ORG_SERVICE_URL). */
  orgServiceUrl: string
  /**
   * DEMO_MODE: `POST /orgs` isteğe bağlı olarak yeni org'u örnek planla (mock) doldurur. Flect'te
   * foldbase kalıcı değilken (her yeniden başlatmada org'lar ve plan gider) planı tek adımda geri getirir.
   */
  demo?: { mock: Mock }
  /** clave-api'nin kendi kimliği (iam, org-service); yoksa bwt_ token'ları ve agent token'ları kapalı. */
  services?: Services | null
  /** MCP (src/mcp.ts): yoksa kapalı. */
  mcp?: McpConfig | null
  /** Eklentiler (src/extensions.ts, #285): yoksa ya da boşsa her kanca boş işlem, self-host sınırsız. */
  extensions?: ClaveExtensions | null
  /** org-service'in kabul çağrısının token doğrulayıcısı (POST /admission); yoksa uç 404. */
  admission?: AdmissionVerifier | null
}

export function createApp(fb: FoldBaseSource, opts: AppOptions) {
  const app = new Hono()
  app.use('*', logger())

  app.get('/healthz', async (c) => {
    try {
      const h = await fb(BOOT_TENANT).health()
      return c.json({ ok: true, service: 'clave-api', foldbase: h.ok })
    } catch {
      return c.json({ ok: false, service: 'clave-api', foldbase: false }, 503)
    }
  })

  // Kimlik baseworks requireAuth'tan (#174): realm JWT'si; bwt_ auth'ta realm token'ına çevrilir (principal.ts).
  const auth = authenticate()
  // /admission kişinin değil org-service'in token'ıyla gelir: kendi doğrulaması var (src/extensions.ts).
  app.use('*', async (c, next) => (c.req.path === '/healthz' || c.req.path === '/admission' || isMcpPath(c.req.path) ? next() : auth(c, next)))
  app.route('/admission', admissionRoutes(opts.extensions, opts.admission ?? null))

  // Kullanıcının kendi token'ını org-service'e/iam'a geçiren uçlar yalnız web oturumuyla.
  for (const path of ['/orgs', '/people', '/people/*', '/invitations', '/invitations/*', '/me/tokens', '/me/tokens/*']) app.use(path, sessionOnly)

  // Kullanıcının org'ları ve her birindeki rolü (web org seçimi için). Org'a bağlı değil.
  app.get('/orgs', async (c) => {
    const orgs = await createOrgClient({ baseUrl: opts.orgServiceUrl, token: realmTokenOf(c) }).listOrgs()
    // sample: örnek (kurgusal şirket) planla açıldı; web "kurgusal veri" uyarısını yalnız orada gösterir.
    // 'aws': örnek plan bugünkü adlarını almadan önce açılmış örnek org'ların işareti; okunmaya devam eder.
    const sampleOf = (o: unknown) => {
      const v = (o as { metadata?: Record<string, unknown> }).metadata?.sample
      return v === 'demo' || v === 'aws'
    }
    return c.json({ orgs: orgs.map((o) => ({
      id: o.id, slug: o.slug, name: o.name, role: o.role, sample: sampleOf(o),
    })) })
  })

  // Yeni org: kullanıcının kendi token'ıyla açılır (sahibi o olur; API kimsenin adına yetki almaz).
  // Slug addan; global tekil olduğu için alınmışsa kısa bir ek alır. `sample: true` yalnız DEMO_MODE'da.
  app.post('/orgs', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown; sample?: unknown; empty?: unknown }
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (name.length < 2 || name.length > 60) return c.json({ error: 'invalid_name', message: 'The org name must be 2–60 characters' }, 400)
    if (body.sample === true && !opts.demo) return c.json({ error: 'sample_unavailable' }, 400)
    // empty: olaysız org, yedekten geri yükleme için (ADR-0009); takvim de yedekten gelir.
    if (body.empty === true && body.sample === true) return c.json({ error: 'invalid_options', message: 'An empty org cannot be created with the sample plan' }, 400)
    const bearer = (c.req.header('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const client = createOrgClient({ baseUrl: opts.orgServiceUrl, token: bearer })
    const base = slugify(name)
    let org
    for (let attempt = 0; ; attempt++) {
      const slug = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`
      try {
        org = await client.createOrg({ name, slug })
        break
      } catch (e) {
        // Eklentinin limiti (org-service'in kabul çağrısı, #287): 402 ve mesajı olduğu gibi kişiye.
        if (e instanceof OrgError && e.status === 402 && e.code === 'limit_reached') return c.json({ error: 'limit_reached', message: e.message }, 402)
        if (!(e instanceof OrgError && e.status === 409) || attempt === 3) throw e
      }
    }
    // Her org bir takvimle başlar: bu yıl, varsayılan Q1–Q4 (ADR-0005). Kurulumda yıl eklenebilir.
    if (body.empty !== true) await ensureFiscalYear(fb(org.id), String(new Date().getUTCFullYear()), actorOf(c))
    const events = body.sample === true && opts.demo ? (await seed(opts.demo.mock, fb(org.id))).events : 0
    // Örnek planlı org işaretlenir (org-service metadata; istemcide yardımcısı yok, düz istek).
    if (events > 0) {
      await fetch(`${opts.orgServiceUrl.replace(/\/+$/, '')}/orgs/${encodeURIComponent(org.id)}/metadata`, {
        method: 'PATCH', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
        body: JSON.stringify({ sample: 'demo' }),
      }).catch((e) => console.warn(`clave-api: could not write the sample org marker (${(e as Error).message})`))
    }
    // Planı, faturalaması varsa, eklenti yapar (org.created; barındırılan serviste yeni org Free'de başlar).
    emitExt(opts.extensions, 'org.created', org.id, { org: { id: org.id, slug: org.slug, name: org.name } }, baseOf(c, factsOf(c), { id: org.id, role: 'owner' }))
    return c.json({ org: { id: org.id, slug: org.slug, name: org.name }, events }, 201)
  })


  // Buradan sonrası bir org bağlamında: X-Org-Id PDP'den geçer, tenant kanonik org id'si.
  // Org bağlamı (#174): org-service'in kararı (resolveOrgContext), çağıranın realm token'ıyla; bwt_ ilerlemez.
  // Kişi, kişinin API token'ı ve agent (OAuth bağlantısı ya da rol agent'ı) aynı yoldan: PDP agent'ın org'daki
  // durumunu da söyler (agent_policy, onay, askı). İki fark:
  //  - "org yok" da 403: hangi org'ların var olduğu dışarı sızmaz;
  //  - agent'ın clave'deki rolü her zaman `agent` (kişinin rolüyle sınırlı olduğunu org-service zaten bilir).
  const forbidden = (c: Context) => c.json({ error: 'forbidden', message: 'You have no access to this org' }, 403)
  const AGENT_REFUSAL: Record<string, string> = {
    agent_pending_approval: 'waits for an owner or admin to approve it on the organization\'s Agents page',
    agent_suspended: 'is suspended in this organization',
  }
  // Org'un kişileri (ADR-0010 faz 3): üye listesi org-service'ten çağıranın realm token'ıyla (org 0.17: bwt_ arkasında da dolu).
  // Agent'lar plandan, kurulumdaki adlar (lider, üyeler) bilinen ad. İstek başına bir kez, tembel: `await c.get('people')()`.
  const resolverOf = (c: Context): Promise<Resolver> => {
    const orgId = c.get('orgId') as string, tenant = fb(orgId)
    const members = createOrgClient({ baseUrl: opts.orgServiceUrl, token: realmTokenOf(c) }).listMembers(orgId).catch(() => [])
    const lookup = opts.services ? (ids: string[]) => iamRead(async () => (await opts.services!.iam()).resolveUsers(ids)) : undefined
    return Promise.all([
      members,
      tenant.query<{ id: string; removed_at?: unknown; state?: unknown }>('clave_agents', { limit: 10_000 }).then((r) => r.rows.filter((a) => !a.removed_at && a.state !== 'removed').map((a) => agentIdOfStream(a.id))),
      readSetup(tenant).then((st) => st.units.flatMap((u) => [u.lead, ...u.members])),
      tenant.query<{ from_ref: string; to_ref: string }>('clave_person_merges', { limit: 10_000 }).then((r) => new Map(r.rows.map((x) => [x.from_ref, x.to_ref]))),
    ]).then(([m, agents, known, merged]) => makeResolver(peopleOf(m, agents), known, lookup, merged))
  }
  const withPeople = (c: Context) => {
    let p: Promise<Resolver> | undefined
    c.set('people', () => (p ??= resolverOf(c)))
  }
  // Eklentilerin istek başına sorduğu bilgiler (src/extensions.ts): tembel, sorulmazsa hiçbir okuma yok.
  function factsOf(c: Context): RequestFacts {
    return {
      agentCount: async () => (await fb(c.get('orgId')).query<{ id: string; removed_at?: unknown; state?: unknown }>('clave_agents', { limit: 10_000 }))
        .rows.filter((a) => !a.removed_at && a.state !== 'removed').length,
      orgName: async () => (await orgInfo(c)).name,
      caller: async () => {
        const w = c.get('who')
        if (w.kind !== 'user') return null
        // Realm token'ında e-posta yok: org'un üye listesinden, orada yoksa iam'dan (faturalama onsuz sipariş alamaz, #287).
        const email = await emailOf(c.get('people'), w.userId)
        return { user_id: w.userId, ...(email ? { email } : {}) }
      },
    }
  }
  const orgScoped = async (c: Context, next: Next) => {
    const w = c.get('who')
    const r = await resolveOrgContext({ base_url: opts.orgServiceUrl }, {
      bearer: realmTokenOf(c), auth: c.get('auth'), orgRef: c.req.header('X-Org-Id') ?? w.orgId,
    })
    if (!r.ok) {
      if (r.error === 'org_not_found' || r.error === 'forbidden') return forbidden(c)
      const why = AGENT_REFUSAL[r.error]
      if (why && w.kind === 'agent') return c.json({ error: r.error, message: `${w.agent} ${why}` }, 403)
      return c.json({ error: r.error, message: r.message }, r.status)
    }
    if (r.org_role === 'service') return c.json({ error: 'forbidden', message: 'Service tokens are not accepted' }, 403)
    c.set('orgId', r.org_id)
    c.set('orgRole', (w.kind === 'agent' ? 'agent' : r.org_role) as never)
    if (w.kind === 'agent') c.set('agentOrgRole', r.org_role)
    withPeople(c)
    return withOrigin(w, r.org_id, fb(r.org_id), next)
  }

  // Org'un adı org-service'ten, çağıranın realm token'ıyla.
  const orgInfo = async (c: Context) => {
    const org = await createOrgClient({ baseUrl: opts.orgServiceUrl, token: realmTokenOf(c) }).getOrg(c.get('orgId'))
    return { id: org.id, slug: org.slug, name: org.name }
  }

  // Kim, hangi org'da, hangi rolle: MCP ve CLI bunu sorar. Org erişimi yoksa da cevap verir (ADR-0010): actor ve neden
  // (agent_pending_approval, agent_suspended, no_org). Rol agent'ında bağlantı ve kişi de görünür (#174).
  app.get('/whoami', async (c) => {
    let inOrg = false, worker: string | null = null
    const denied = await orgScoped(c, async () => { inOrg = true; worker = await currentWorker() })
    const w = c.get('who')
    const agent = w.kind === 'agent' ? { person: `user:${w.person}`, ...(w.act ? { via_connection: w.act } : {}), ...(w.sessionId ? { session_id: w.sessionId } : {}) } : {}
    if (!inOrg) {
      const body = denied ? ((await denied.clone().json().catch(() => ({}))) as { error?: string }) : {}
      return c.json({ org: null, role: 'none', actor: actorOf(c), ...agent, reason: body.error ?? 'no_org' })
    }
    // Etkin freeze'ler (ADR-0013): agent oturum başında bilsin; yoksa alan yok (eski yanıt aynı kalır).
    const freezes = activeFreezes(await readProjectSettings(fb(c.get('orgId'))))
    // Eklentilerin bağlantıları (yalnız eklenti varsa alan gelir): web üst çubuğa ve ayarlara koyar.
    const menu = await menuOf(opts.extensions, baseOf(c, factsOf(c)))
    return c.json({
      org: await orgInfo(c), role: c.get('orgRole'), actor: actorOf(c), ...agent, ...(worker ? { worker } : {}), ...(menu.length ? { menu } : {}),
      ...(freezes.length ? { freezes } : {}),
    })
  })

  // Zamanlayıcı yokken (Flect F7) süresi dolan lease'ler okumada düşer (ADR-0007); MCP araçları da buradan okur.
  // `viewer`: okuyanın adları ve handle'ı. Pano "My items"ı bununla süzer: kişinin kendi işleri (owner `Ada L`) ve
  // agent'larınınki (`software@ada`). Handle iam'dan (`me`), kişi başına 10 dk önbellekte; iam yoksa handle null.
  app.get('/plan.json', orgScoped, async (c) => {
    const tenant = fb(c.get('orgId'))
    await expireLeases(tenant)
    const people = await c.get('people')()
    const actor = await actorCtx(c)
    const reader = { ...readerOf(c, people), live: liveSession }   // istemciyi ve boştaki pencereyi kim görür (ADR-0015)
    const plan = planForRole(planForActor(await buildPlan(tenant, Date.now(), people, reader), actor), c.get('orgRole'))
    return c.json({ ...plan, viewer: await viewerOf(c, actor) })
  })
  const readerOf = (c: Context, people: Resolver) => {
    const w = c.get('who'), me = `user:${w.kind === 'agent' ? w.person : w.userId}`
    return { refs: people.aliases(me).filter(isUserRef), manager: maySetUp(c) }
  }
  // İş ayrıntısı (ADR-0017): tek iş ya da istek, tam günlüğüyle; plan.json ile aynı süzgeçler. `events` o işin son 7 günlük
  // akış satırları (panel canlı yenilemede plan.json'un `events[]`ine katar). Viewer ve dönem dışı iş 404.
  app.get('/items/:id', orgScoped, async (c) => {
    const tenant = fb(c.get('orgId'))
    await expireLeases(tenant)
    const ref = c.req.param('id') ?? '', id = ref.startsWith('ap-') ? ref : (await findItem(tenant, ref)).id
    const people = await c.get('people')()
    const actor = await actorCtx(c)
    const plan = planForRole(planForActor(await buildPlan(tenant, Date.now(), people, readerOf(c, people), { only: id }), actor), c.get('orgRole'))
    const item = plan.items[0]
    if (!item) throw new Invalid('not_found', 'No such item', 404)
    return c.json({ item, events: plan.events })
  })
  const handles = new Map<string, { handle: string | null; until: number }>()
  async function viewerOf(c: Context, actor: { kind: string; name: string; aliases?: string[] }) {
    if (actor.kind === 'agent') return { names: [actor.name, `agent:${actor.name}`], handle: actor.name.split('@')[1] ?? null }
    const key = actor.name, hit = handles.get(key)
    let handle = hit && hit.until > Date.now() ? hit.handle : undefined
    if (handle === undefined) {
      const iamUrl = opts.services?.iamUrl
      handle = iamUrl ? await createIamClient({ baseUrl: iamUrl, token: realmTokenOf(c) }).me().then((m) => m.handle || null, () => null) : null
      handles.set(key, { handle, until: Date.now() + 10 * 60_000 })
    }
    return { names: [...new Set([...(actor.aliases ?? [actor.name]), ...(handle ? [handle] : [])])], handle }
  }

  // Plan kurulumu: takvim, birimler, iş kolları, hedefler (owner/admin).
  app.use('/setup', orgScoped)
  app.use('/setup/*', orgScoped)
  app.route('/setup', setupRoutes(fb))
  // Kişiler ve davetler: org-service'in uçları, kullanıcının kendi token'ıyla (src/people.ts).
  app.use('/people', orgScoped)
  app.use('/people/*', orgScoped)
  app.route('/people', peopleRoutes(opts.orgServiceUrl))
  // Kişi birleştirme kendi yolunda: /people jwtOnly'dir (org-service'e kullanıcı token'ı), birleştirme bwt_ ile de çalışmalı.
  app.use('/person-merges', orgScoped)
  app.route('/person-merges', mergeRoutes(fb))   // POST /person-merges (src/person-merge.ts)
  app.route('/invitations', myInvitationRoutes(opts.orgServiceUrl))
  // Agent'lar (plandaki kayıt + iam agent token'ları) ve kişisel token'lar (iam cli) (src/agents.ts).
  app.use('/agents', orgScoped)
  app.use('/agents/*', orgScoped)
  app.route('/agents', agentRoutes(fb, liveSession))
  // MCP `clave_session_start { as }` (#174): rol agent'ının plandaki profili ve oturum günlüğü.
  app.use('/sessions/*', orgScoped)
  app.post('/sessions/start', async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as SessionStart
    const base = baseOf(c, factsOf(c))
    const r = await startAgentSession(fb(c.get('orgId')), c, b, opts.extensions, base)
    if ('refused' in r) return c.json(r.refused.body, r.refused.status as 402)
    if (r.registered) emitExt(opts.extensions, 'agent.registered', r.agent, { agent: r.agent }, base)
    return c.json(r)
  })
  // Oturumunu kaybeden pencere worker anahtarıyla önceki rolünü ve project'ini bulur (ADR-0015, #254).
  app.get('/sessions/worker/:key', async (c) => c.json(await readWorker(fb(c.get('orgId')), c, c.req.param('key'))))
  app.use('/me/tokens', async (c, next) => (c.req.method === 'POST' ? orgScoped(c, next) : next()))
  app.route('/me/tokens', myTokenRoutes(opts.services?.iamUrl ?? null))
  app.use('/items', orgScoped)
  app.use('/items/*', orgScoped)
  app.route('/items', itemRoutes(fb))
  // Agent işi çeker, tutar, bitirir; insan review verir (ADR-0007, src/claims.ts).
  app.route('/items', claimRoutes(fb, liveSession))
  // Yorum ve yapılı kanıt (ADR-0010 faz 4, src/comments.ts).
  app.route('/items', commentRoutes(fb))
  // Bağlar (ADR-0010 faz 5, src/links.ts): POST /items/:id/links, DELETE /links/:id.
  for (const p of ['/links', '/links/*']) app.use(p, orgScoped)
  app.route('/', linkRoutes(fb))
  // Scoped label'lar (ADR-0012, src/labels.ts): /labels registry, PUT /items/:id/labels.
  for (const p of ['/labels', '/labels/*']) app.use(p, orgScoped)
  app.route('/', labelRoutes(fb))
  // Project settings (ADR-0013, src/project-settings.ts): GET/PUT /projects/:key/settings.
  app.use('/projects/*', orgScoped)
  app.route('/', projectSettingsRoutes(fb))
  // Hedef ölçümü (ADR-0016, src/goal-measure.ts): GET/POST /goals/:fy/:key/measurements.
  app.use('/goals/*', orgScoped)
  app.route('/', goalMeasureRoutes(fb))
  // Project memory, brief, oturum başı ve güncellemeler (ADR-0013 faz 3, src/memory.ts).
  for (const p of ['/memory/*', '/session', '/updates']) app.use(p, orgScoped)
  app.route('/', memoryRoutes(fb))
  // İstekler (ADR-0010, src/approvals.ts): onay ve soru, karar ve cevap, gelen kutusu.
  for (const p of ['/approvals', '/approvals/*', '/inbox']) app.use(p, orgScoped)
  app.route('/', approvalRoutes(fb))
  // Özetler (src/summaries.ts): güncel olmayan düğümler ve girdileri; yazan yalnız agent.
  app.use('/summaries', orgScoped)
  app.use('/summaries/*', orgScoped)
  app.route('/summaries', summaryRoutes(fb))
  // Yedek ve geri yükleme (ADR-0009, src/backup.ts): owner/admin.
  app.use('/backup', orgScoped)
  app.use('/restore', orgScoped)
  app.route('/', backupRoutes(fb, orgInfo))

  // MCP (src/mcp.ts, @baseworks/mcp): Flect'te api `expose = "/v1/mcp"`, önek silinir ve istek `/`'a düşer; yerelde `/mcp`.
  // Yapılandırma yoksa (MCP_PUBLIC_URL, AUTH_URL, servis kimliği) MCP kapalı: 503.
  if (opts.mcp) mountMcp(app, fb, opts.mcp)
  else for (const p of ['/', '/mcp']) app.all(p, (c) => c.json({ error: 'unavailable', message: 'MCP is not configured here' }, 503))

  // Canlı akış (src/events.ts): org'un olay günlüğü SSE ile; istemci bildirimi alıp plan.json'ı tazeler.
  app.use('/events', orgScoped)
  app.route('/events', eventRoutes(new EventHub(fb)))

  // Eklentilerin uçları (/x/<ad>/…), org bağlamından sonra; GET /x yüklü eklentileri listeler (#285). Faturalama
  // (barındırılan servis) buradan gelir: clave'in kendisinde plan, ödeme ya da limit yok.
  if (opts.extensions) {
    app.use('/x', orgScoped)
    app.use('/x/*', orgScoped)
    app.route('/x', opts.extensions.routes((c) => baseOf(c as Context, factsOf(c as Context))))
  }

  app.notFound((c) => c.json({ error: 'not_found' }, 404))
  // Ayrıntı yalnız log'a: istemciye stack ya da iç mesaj gitmez (eski clave-api'nin hatası).
  // Üst servis hataları (iam, org-service, foldbase, auth service-token) 502 `upstream_error` + hangi servis:
  // aralıklı "internal_error"ın nedeni Flect'te log'suz bulunamıyordu. İç mesaj yine gitmez.
  app.onError((err, c) => {
    if (err instanceof Invalid) return c.json({ error: err.code, message: err.message }, err.status)
    const up = upstreamOf(err)
    console.error(`clave-api: ${c.req.method} ${c.req.path} → ${up ? `${up.upstream} ${up.status}` : 'internal_error'}`, err)
    if (up) return c.json({ error: 'upstream_error', ...up }, 502)
    return c.json({ error: 'internal_error' }, 500)
  })
  return app
}
