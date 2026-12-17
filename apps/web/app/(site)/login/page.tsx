// clave'in kendi giriş sayfası, sitenin görünümünde (site.css). Kimlik auth-service'in OIDC sağlayıcısında, ama
// onun ekranı görünmez: her düğme auth-service'in /v1/auth/login/<ad> yoluna gider, o da sağlayıcıya "doğrudan bu
// IdP" der (auth 1.1.0, OIDC_IDPS). Düğmeler auth'un /idps listesinden; liste boşsa (yerel dev) yalnız düz giriş kalır.
// Oturum açıksa doğrudan hedefe. REALM_PAGES=1 (#173): ekran auth'un /auth/login sayfası, bu sayfa yalnız yönlendirir.
import { BrandMark } from "@/components/BrandMark";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { realmLoginPath, realmPages } from "@/lib/realm";
import { authApiBase, getSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

/** Yalnız göreli yol; başka siteye yönlendirme yok (auth da ayrıca denetler). */
const safe = (p: string | undefined) => (p && p.startsWith("/") && !p.startsWith("//") ? p : "/app");

const PROVIDERS: Record<string, { label: string; icon: React.ReactNode }> = {
  google: {
    label: "Google",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8z" />
        <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24z" />
        <path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.6V6.7h-4a12 12 0 0 0 0 10.8l4-3.1z" />
        <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.7l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
      </svg>
    ),
  },
  github: {
    label: "GitHub",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
        <path d="M12 .5a11.5 11.5 0 0 0-3.6 22.4c.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.4 1 .1-.8.4-1.3.8-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A11.5 11.5 0 0 0 12 .5z" />
      </svg>
    ),
  },
  apple: {
    label: "Apple",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
        <path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9a4.8 4.8 0 0 0-3.8-2c-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9a5 5 0 0 0-4.2 2.6c-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.5 1.3 0 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5a11 11 0 0 0 1.4-2.9 4.5 4.5 0 0 1-2.6-4zM13.9 5c.7-.8 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z" />
      </svg>
    ),
  },
};

async function providers(): Promise<string[]> {
  if (!process.env.AUTH_SERVICE_URL) return [];
  const r = await fetch(`${authApiBase()}/idps`, { cache: "no-store" }).catch(() => null);
  if (!r?.ok) return [];
  return (((await r.json()) as { idps?: string[] }).idps ?? []).filter((n) => /^[a-z0-9-]+$/.test(n));
}

export default async function Login({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const returnTo = safe((await searchParams).returnTo);
  if (await getSession()) redirect(returnTo);
  if (realmPages()) redirect(realmLoginPath(returnTo));
  const names = await providers();
  const q = `returnTo=${encodeURIComponent(returnTo)}`;
  return (
    <div className="signin">
      <header className="signin-top">
        <a className="brand" href="/" aria-label="clave home"><BrandMark />clave</a>
        <a className="btn btn-ghost btn-sm" href="/docs">Documentation</a>
      </header>
      <main className="signin-main">
        <h1>Welcome back</h1>
        <p className="signin-sub">Sign in to your account</p>
        <div className="signin-idps">
          {names.map((n) => (
            <a key={n} className="signin-idp" href={`/v1/auth/login/${n}?${q}`}>
              {PROVIDERS[n]?.icon}
              <span>Continue with {PROVIDERS[n]?.label ?? n}</span>
            </a>
          ))}
          {names.length === 0 && <a className="signin-idp" href={`/v1/auth/login?${q}`}>Sign in</a>}
        </div>
        {names.length > 0 && (
          <>
            <div className="signin-or"><span>or</span></div>
            <a className="signin-other" href={`/v1/auth/login?${q}`}>Other sign-in options</a>
          </>
        )}
        <p className="signin-new">New to clave? Signing in creates your account; you name your org and pick a plan next.</p>
      </main>
      <footer className="signin-legal">
        By continuing, you agree to the <a href="https://dotlabs.dev/terms.html">dotlabs Terms of Service</a> and the <a href="/terms">clave terms</a>. See our <a href="/privacy">Privacy Policy</a> for how we handle your data.
      </footer>
    </div>
  );
}
