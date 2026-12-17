// clave-api'nin kendi kimliğiyle iam-service ve org-service istemcileri. clave burada hiçbir kural
// yazmaz; yalnız `@baseworks/iam` ve `@baseworks/org` istemcilerini kurar.
//
// Org'a ait token'ı (`agent`) yalnız iam'ın IAM_ORG_TOKEN_ISSUERS listesindeki servis basar: clave-api.
// Kimliği auth-service'ten (`POST /service-token`, AUTH_SERVICE_CLIENTS=clave-api:<secret>) gelir;
// serviceToken() onu saklar ve süresi dolmadan yeniler.
//   IAM_SERVICE_URL         iam kökü (yerelde http://127.0.0.1:3107, Flect'te calls = ["iam"])
//   AUTH_URL                auth-service kökü (yerelde http://127.0.0.1:3103, Flect'te public /v1/auth)
//   CLAVE_API_AUTH_SECRET   clave-api'nin auth client secret'ı
// Biri yoksa servis kimliği kapalıdır (null): bwt_ token'ları ve agent token'ları 503, gerisi çalışır.
import { serviceToken, type ServiceTokenSource } from '@baseworks/auth/service-token'
import { IamError, createIamClient, type IamClient } from '@baseworks/iam'
import { createOrgClient, type OrgClient } from '@baseworks/org'

export const CLIENT_ID = 'clave-api'

/** clave-api'nin kendi kimliğiyle bir iam istemcisi; her çağrıda güncel token'la. */
export type IamSource = () => Promise<IamClient>

export type Services = {
  token: ServiceTokenSource
  iamUrl: string
  /** clave-api olarak iam (agent token bas, listele, iptal; bwt_ doğrula). */
  iam: IamSource
  /** clave-api olarak org-service (org'u bul, bir kullanıcının rolünü sor). */
  org: () => Promise<OrgClient>
}

export function servicesFromEnv(env: NodeJS.ProcessEnv = process.env): Services | null {
  const iamUrl = env.IAM_SERVICE_URL, authUrl = env.AUTH_URL, clientSecret = env.CLAVE_API_AUTH_SECRET, orgUrl = env.ORG_SERVICE_URL
  if (!iamUrl || !authUrl || !clientSecret || !orgUrl) return null
  const token = serviceToken({ auth_url: authUrl, client_id: CLIENT_ID, client_secret: clientSecret })
  return {
    token, iamUrl,
    iam: async () => createIamClient({ baseUrl: iamUrl, token: await token() }),
    org: async () => createOrgClient({ baseUrl: orgUrl, token: await token() }),
  }
}

/**
 * Okuma amaçlı (idempotent) iam çağrısı: 5xx ya da ağ hatasında bir kez, kısa bekleyip yeniden dener (#94). Prod'da boşta
 * kalan bağlantıdan sonraki ilk çağrı ara sıra `upstream iam 500` alıyordu; ikinci deneme geçiyordu. Kök neden iam'ın
 * foldbase bağlantısında; bu yalnız etkiyi siler. Yazma çağrılarında (token bas, iptal) kullanma.
 */
export async function iamRead<T>(fn: () => Promise<T>, delayMs = 200): Promise<T> {
  try { return await fn() } catch (e) {
    const transient = e instanceof IamError ? e.status >= 500 : e instanceof TypeError   // fetch failed: ECONNRESET vb.
    if (!transient) throw e
    await new Promise((r) => setTimeout(r, delayMs))
    return fn()
  }
}

/** Yalnız iam (testler ve geriye dönük kullanım için). */
export function iamFromEnv(env: NodeJS.ProcessEnv = process.env): IamSource | null {
  return servicesFromEnv(env)?.iam ?? null
}
