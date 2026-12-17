// Tek foldbase istemcisi (ADR-0004): foldbase'e yalnız clave-api konuşur.
//
// Token auth-service'ten (baseworks ADR 0013): clave-api kendi kimliğiyle (`clave-api`, CLAVE_API_AUTH_SECRET)
// `aud: foldbase` token'ı ister; auth onu ES256 imzalar, foldbase JWKS ile doğrular. foldbase'in imza
// secret'ı (FOLDBASE_JWT_SECRET) artık clave-api'de durmaz. auth'ta `AUTH_SERVICE_AUDIENCES=foldbase=…,clave-api`.
//   FOLDBASE_SERVICE_URL   yerelde http://127.0.0.1:3601, Flect'te [[services]] foldbase
//   AUTH_URL               auth-service'in API'si (/service-token)
//   CLAVE_API_AUTH_SECRET  clave-api'nin auth'taki istemci secret'ı (AUTH_SERVICE_CLIENTS)
// Token'da org_id yok: foldbase tenant'ı istek başına X-Tenant-ID'den alır (withTenant).
// Tenant = org'un kanonik id'si, istek başına (requireOrg'un çözdüğü). Org id'si bir başlıktan
// asla doğrudan gelmez: PDP doğrular (eski clave-api'nin X-Org-Id açığı).
import { foldbaseTokenSource } from '@baseworks/auth/service-token'
import { FoldBase } from '@baseworks/foldbase'
import { ALL, policies } from '@clave/schema'

const SUBJECT = 'clave-api'

export type FoldBaseSource = (tenant: string) => FoldBase

/** Tanım kaydının tenant'ı: kayıt, çağıranın tenant'ı için rebuild tetikler; burada boş kalır. */
export const BOOT_TENANT = 'clave-boot'

/** Token'ı auth'tan gelen (kendini önbellekleyip yenileyen), tenant'ı istek başına seçilen istemci kaynağı. Sorgular `service` rolüyle. */
export function foldbaseFromEnv(env: NodeJS.ProcessEnv = process.env): FoldBaseSource {
  const url = env.FOLDBASE_SERVICE_URL, authUrl = env.AUTH_URL, secret = env.CLAVE_API_AUTH_SECRET
  if (!url || !authUrl || !secret) throw new Error('FOLDBASE_SERVICE_URL, AUTH_URL and CLAVE_API_AUTH_SECRET are required')
  const token = foldbaseTokenSource({ auth_url: authUrl, client_id: SUBJECT, client_secret: secret, env })
  const fb = new FoldBase({ baseUrl: url, token }).withAuth({ uid: SUBJECT, role: 'service' })
  return (tenant) => fb.withTenant(tenant)
}

/** Projeksiyon ve policy tanımları; idempotent (aynı adla yeniden kayıt). Açılışta çalışır. */
export async function registerDefinitions(fb: FoldBase): Promise<void> {
  for (const p of ALL) await fb.putProjection(p.def)
  for (const pol of policies) await fb.putPolicy({ ...pol })
}
