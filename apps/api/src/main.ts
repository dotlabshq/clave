// clave-api sunucusu. Uygulama index.ts'te (testler onu doğrudan kullanır); burası yalnız açılış.
//
// Flect'te private sibling adresleri (ORG_SERVICE_URL, FOLDBASE_SERVICE_URL) Consul şablonuyla gelir:
// sibling sağlıklı değilken boştur, değer gelince Nomad uygulamayı yeniden başlatır. Bu yüzden eksik
// sibling adresi bir hata değil, beklemedir: API düşmez (düşerse kendi adresi de oynar ve grubu zincirleme
// yeniden başlatır), /healthz 503 ile bekler. Yapılandırma hataları ise açılışta düşürür.
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { BOOT_TENANT, foldbaseFromEnv, registerDefinitions } from './foldbase'
import { admissionVerifierFromEnv, loadClaveExtensions } from './extensions'
import { createApp } from './index'
import { loadMock } from './seed'
import { servicesFromEnv } from './iam'
import { migrateOnBoot } from './user-ids'

const env = process.env
for (const k of ['AUTH_JWKS_URI', 'AUTH_ISSUER', 'AUTH_AUDIENCE', 'AUTH_URL', 'CLAVE_API_AUTH_SECRET']) if (!env[k]) throw new Error(`${k} is required`)
if (env.FOLDBASE_JWT_SECRET) throw new Error('Do not give clave-api FOLDBASE_JWT_SECRET (it can mint foldbase tokens for any tenant); its foldbase token comes from auth-service (ADR 0013)')
if (env.JWT_SECRET) throw new Error('Do not give clave-api JWT_SECRET (anyone could mint HS256 tokens); use AUTH_JWKS_URI only')

const port = Number(env.PORT ?? 3002)
// Eklentiler (#285): APP_EXTENSIONS boşsa yok, her kanca boş işlem. Yüklenemeyen ya da APP_EXTENSIONS_REQUIRED'da olup
// gelmeyen eklenti açılışı durdurur: barındırılan clave faturalamasız (sınırsız) açılmasın.
const extensions = await loadClaveExtensions(env)
for (const x of extensions.list()) console.log(`clave-api: extension ${x.name} ${x.version}`)
const waiting = ['ORG_SERVICE_URL', 'FOLDBASE_SERVICE_URL'].filter((k) => !env[k])
let registered = false

const root = new Hono()
root.get('/healthz', (c) =>
  waiting.length || !registered
    ? c.json({ ok: false, service: 'clave-api', waiting: waiting.length ? waiting : ['foldbase definitions'] }, 503)
    : c.json({ ok: true, service: 'clave-api' }))

if (waiting.length) {
  console.warn(`clave-api: waiting for sibling addresses (${waiting.join(', ')}); Flect restarts when they arrive`)
  root.all('*', (c) => c.json({ error: 'unavailable' }, 503))
} else {
  const fb = foldbaseFromEnv()
  const demo = env.DEMO_MODE === '1'
  const services = servicesFromEnv()
  if (!services) console.warn('clave-api: no service identity (IAM_SERVICE_URL/AUTH_URL/CLAVE_API_AUTH_SECRET); bwt_ tokens are off')
  // MCP (#174, @baseworks/mcp): herkese açık adresi (token'larının audience'ı), realm'in issuer'ı, auth'un API'si ve
  // clave-api'nin servis kimliği (exchange için). Biri yoksa MCP kapalı.
  const mcp = env.MCP_PUBLIC_URL && env.AUTH_URL && services
    ? { resource: env.MCP_PUBLIC_URL, issuer: env.AUTH_ISSUER!, authUrl: env.AUTH_URL, serviceToken: services.token, agents: env.MCP_AGENTS !== '0' }
    : null
  if (!mcp) console.warn('clave-api: MCP is off (needs MCP_PUBLIC_URL, AUTH_URL and the service identity)')
  const app = createApp(fb, { orgServiceUrl: env.ORG_SERVICE_URL!, services, mcp, extensions, admission: admissionVerifierFromEnv(env), ...(demo ? { demo: { mock: loadMock() } } : {}) })
  root.all('*', (c) => (registered ? app.fetch(c.req.raw) : c.json({ error: 'unavailable' }, 503)))
  // foldbase açılışta henüz dinlemiyor olabilir: düşmek yerine artan aralıkla yeniden dene.
  void (async () => {
    for (let attempt = 1, delay = 1000; ; attempt++, delay = Math.min(delay * 2, 30_000)) {
      try {
        await registerDefinitions(fb(BOOT_TENANT))
        registered = true
        console.log(`clave-api: definitions registered${demo ? ', DEMO_MODE' : ''}`)
        // Tek seferlik kimlik geçişi; iş bitince ayar kaldırılır.
        if (env.MIGRATE_USER_IDS) migrateOnBoot(env.MIGRATE_USER_IDS)
        return
      } catch (e) {
        console.warn(`clave-api: registering definitions in foldbase, attempt ${attempt} failed (${(e as Error).message}); retrying in ${delay} ms`)
        await new Promise((r) => setTimeout(r, delay))
      }
    }
  })()
}

serve({ fetch: root.fetch, port }, () => console.log(`clave-api :${port}`))
