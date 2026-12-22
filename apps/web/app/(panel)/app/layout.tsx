import { BrandMark } from "@/components/BrandMark";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignupMark } from "@/components/SignupMark";
import { SIGNUP_COOKIE } from "@/lib/signup";
import { Menu } from "@/components/Menu";
import { loadStatus, settingsLinks } from "@/lib/extensions";
import { dataMode } from "@/lib/data";
import { ROLE, activeOrg, listOrgs } from "@/lib/orgs";
import { myInvitations } from "@/lib/people";
import { accountPagePath, orgPagePath, realmLogoutPath, realmPages } from "@/lib/realm";
import { getSession, logoutUrl, loginUrl } from "@/lib/session";
import "./app.css";

// Panel: her istekte oturum sorulur; yoksa giriş (dev formu ya da OIDC) ve geri /app.
// Üst çubuk: solda aktif org ve eklentilerin rozeti (menüde diğer org'lar, eklenti bağlantıları, yeni org), sağda
// kullanıcı (Ayarlar, Çıkış). Org'u olmayan /start'a gider: org orada açılır, davetler de orada.
// REALM_PAGES=1 (#173): kişinin hesabı ve org'un üyeleri/ayarları realm'in sayfalarında; menü oraya bağlantı verir (↗).
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect(loginUrl("/app"));
  const who = session.name || session.email || session.subject;
  // Mock modda org yok: veri dosyadan gelir.
  const live = dataMode() === "live";
  const [orgs, org, invites] = live ? await Promise.all([listOrgs(), activeOrg(), myInvitations()]) : [[], null, []];
  if (live && !org) redirect("/start");
  // Eklentilerin rozeti (ör. barındırılan serviste plan) org adının yanında; eklenti yoksa ya da cevap vermezse yok.
  const [status, links] = live && org ? await Promise.all([loadStatus(), settingsLinks()]) : [[], []];
  const realm = realmPages() && live;
  const signedUp = (await cookies()).get(SIGNUP_COOKIE)?.value === "1";
  const back = "/app";
  const out = <span className="menu-out" aria-hidden>↗</span>;
  return (
    <>
      <header className="appbar">
        <a className="appbar-brand" href="/app" aria-label="clave home"><BrandMark size={18} />clave</a>
        {org && (
          <Menu className="appbar-org" label={<><span className="appbar-orgname">{org.name}</span><span className="appbar-role">{ROLE[org.role] ?? org.role}</span>{status.map((s) => <span key={s.text} className="appbar-plan">{s.text}</span>)}</>}>
            <div className="menu-label">Your orgs</div>
            {orgs.map((o) => (
              <a key={o.id} role="menuitem" href={`/app/org?ref=${encodeURIComponent(o.slug)}`} aria-current={o.id === org.id ? "true" : undefined}>
                <span>{o.name}</span><span className="menu-meta">{ROLE[o.role] ?? o.role}</span>
              </a>
            ))}
            {realm && <a role="menuitem" href={orgPagePath("choose", { returnTo: "/app/org" })}><span>All organizations</span>{out}</a>}
            <hr />
            {status.filter((s) => s.cta).map((s) => <a key={s.href} role="menuitem" href={s.href}>{s.cta}</a>)}
            {links.map((l) => <a key={l.href} role="menuitem" href={l.href}>{l.label}</a>)}
            <a role="menuitem" href="/start?new=1">+ New org</a>
          </Menu>
        )}
        <Menu className="appbar-user" align="right" label={<><span className="appbar-who">{who}</span>{invites.length > 0 && <span className="menu-badge" title="Pending invitations">{invites.length}</span>}</>}>
          {session.email && <div className="menu-label" title={session.email}>{session.email}</div>}
          {realm ? (
            <>
              {/* Kısa menü (#173): profil realm'in hesap sayfası, geri kalan her ayar tek yerde, clave'in Ayarlar'ında. */}
              <a role="menuitem" href={accountPagePath("profile", { returnTo: back })}><span>Profile</span>{out}</a>
              {org && <a role="menuitem" href="/app/settings">Settings</a>}
              {invites.length > 0 && <a role="menuitem" href={orgPagePath("invitations-to-me", { returnTo: "/app/org" })}><span>Invitations</span><span className="menu-badge">{invites.length}</span></a>}
              <hr />
              <a role="menuitem" href={realmLogoutPath("/")}>Sign out</a>
            </>
          ) : (
            <>
              {org && <a role="menuitem" href="/app/settings">Settings</a>}
              {live && <a role="menuitem" href="/app/invitations"><span>Invitations</span>{invites.length > 0 && <span className="menu-badge">{invites.length}</span>}</a>}
              {/* Bağlantı bir navigasyon: auth cookie'leri temizler ve landing'e döner. */}
              <a role="menuitem" href={logoutUrl("/")}>Sign out</a>
            </>
          )}
        </Menu>
      </header>
      {children}
      {signedUp && <SignupMark />}
    </>
  );
}
