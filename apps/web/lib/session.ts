// Oturum auth-service'tedir; web yalnızca sorar. Cookie (oidc_session) auth'un imzasıyla
// HttpOnly tutulur, web onu çözmez: sunucu tarafında auth'un /session'ına iletir.
//   AUTH_SERVICE_URL: auth'un iç adresi (yerelde http://127.0.0.1:3603/api, selfhost'ta http://auth:3000/api).
//   AUTH_SERVICE_PATH: adres yalnız kökü veriyorsa auth 2.x API'sinin yolu, "/api" (#174).
// Giriş clave'in kendi sayfasından (/login): düğmeler /v1/auth/login/<idp> (OIDC sağlayıcısı) ya da düz
// /v1/auth/login (yerelde dev formu).
import { cache } from "react";
import { cookies } from "next/headers";

export const SESSION_COOKIE = "oidc_session";

/** auth-service'in API kökü: AUTH_SERVICE_URL + AUTH_SERVICE_PATH (auth 2.x'te "/api"). */
export function authApiBase(): string {
  const base = process.env.AUTH_SERVICE_URL;
  if (!base) throw new Error("AUTH_SERVICE_URL is required");
  return `${base.replace(/\/+$/, "")}${(process.env.AUTH_SERVICE_PATH ?? "").replace(/\/+$/, "")}`;
}

export type Session = {
  is_authenticated: true;
  subject: string;
  email: string;
  name: string;
  issuer: string;
  expires_at: number;
  user_id?: string;
};

export async function getSession(): Promise<Session | null> {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  // Yalnız oturum cookie'si iletilir; tarayıcının diğer cookie'leri auth'a gitmez.
  const r = await fetch(`${authApiBase()}/session`, {
    headers: { cookie: `${SESSION_COOKIE}=${raw}` },
    cache: "no-store",
  });
  if (r.status === 401) return null;
  if (!r.ok) throw new Error(`auth /session: HTTP ${r.status}`);
  const s = (await r.json()) as Session | { is_authenticated: false };
  return s.is_authenticated ? s : null;
}

/**
 * API için kısa ömürlü kimlik token'ı (ES256, aud = realm). auth-service'in `/token`'ı oturum
 * cookie'sinden basar; web onu yalnız sunucu tarafında, API çağrısının Authorization başlığında
 * kullanır, tarayıcıya vermez. Oturum yoksa null.
 */
export const getAccessToken = cache(async (): Promise<string | null> => {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const r = await fetch(`${authApiBase()}/token`, {
    headers: { cookie: `${SESSION_COOKIE}=${raw}` },
    cache: "no-store",
  });
  if (r.status === 401) return null;
  if (!r.ok) throw new Error(`auth /token: HTTP ${r.status}`);
  return ((await r.json()) as { token: string }).token;
});

/** Tarayıcı yolları (aynı origin'de /v1/auth). returnTo yalnız göreli yol: auth başkasını reddeder. */
export const loginUrl = (returnTo: string) => `/login?returnTo=${encodeURIComponent(returnTo)}`;
export const logoutUrl = (returnTo = "/") => `/v1/auth/logout?returnTo=${encodeURIComponent(returnTo)}`;
