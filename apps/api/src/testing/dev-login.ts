// e2e testleri için: yerel realm'in (infra/realm, auth 2.7) dev formuyla giriş. `just realm-test`.
const env = process.env

const subOf = (token: string) => (JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as { sub?: string }).sub ?? ''
const IAM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-/

export interface DevSession {
  /** Oturumun realm JWT'si (web oturumu, via session). */
  token: string
  /** auth'un oturum cookie'si (`oidc_session=…`): OAuth onay sayfası bununla açılır. */
  cookie: string
  /** auth-service kökü (ikinci dev kullanıcısı için başka auth). */
  origin: string
}

/**
 * auth-service dev formuyla giriş (`/ui/login`) → oturum cookie'si → `/api/token`. Tarayıcının yaptığının aynısı.
 * auth'un iam kaydı yetişmezse token ham dev kimliğini taşır; iam id'li token gelene kadar birkaç kez yeniden girilir.
 */
export async function devSession(o: { origin?: string; username?: string; password?: string } = {}): Promise<DevSession> {
  const origin = (o.origin ?? env.AUTH_ORIGIN ?? '').replace(/\/+$/, '')
  const form = new URLSearchParams({ username: o.username ?? env.AUTH_DEV_USER ?? 'admin', password: o.password ?? env.AUTH_DEV_PASSWORD!, returnTo: '/' })
  let out: DevSession = { token: '', cookie: '', origin }
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 300 * attempt))
    const r = await fetch(`${origin}/ui/login`, { method: 'POST', body: form, redirect: 'manual' })
    const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0] ?? '').find((c) => c.startsWith('oidc_session='))
    if (!cookie) throw new Error(`dev login failed: HTTP ${r.status}`)
    const t = await fetch(`${origin}/api/token`, { headers: { cookie } })
    out = { token: ((await t.json()) as { token: string }).token, cookie, origin }
    if (IAM_ID.test(subOf(out.token))) return out
  }
  return out
}

/** Yalnız token (eski çağrılar). */
export async function devLogin(o: { origin?: string; username?: string; password?: string } = {}): Promise<string> {
  return (await devSession(o)).token
}

/** İkinci dev kullanıcısı (ayse, infra/realm `--profile e2e` auth2). */
export const AUTH2 = 'http://127.0.0.1:3613'
export const ayseSession = () => devSession({ origin: AUTH2, username: 'ayse', password: 'ayse-local-test' })
export const auth2Up = async () => fetch(`${AUTH2}/healthz`).then((r) => r.ok, () => false)
