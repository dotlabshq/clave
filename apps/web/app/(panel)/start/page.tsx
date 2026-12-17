// İlk org: landing'den ya da girişten gelinir. Önce giriş; org'u olan panele gider (yeni org için ?new=1).
// Org'a ad verilir ve açılır; davet edilen biri bunun yerine daveti kabul edebilir. Plan seçimi yok: barındırılan
// sürümde yeni org Free'de başlar, plan sonra Ayarlar'da eklentinin sayfasından değişir.
import { BrandMark } from "@/components/BrandMark";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { FLASH_COOKIE } from "@/lib/http";
import { MyInvitations } from "@/components/MyInvitations";
import { OrgCreateForm } from "@/components/OrgCreateForm";
import { listOrgs } from "@/lib/orgs";
import { myInvitations } from "@/lib/people";
import { getSession, loginUrl, logoutUrl } from "@/lib/session";
import "../app/app.css";

export const dynamic = "force-dynamic";

export default async function Start({ searchParams }: { searchParams: Promise<{ new?: string; error?: string }> }) {
  const { new: fresh, error } = await searchParams;
  // Limit mesajı (eklentiden) /app/orgs'un bıraktığı tek seferlik cookie'de; adreste değil.
  const message = error === "limit_reached" ? (await cookies()).get(FLASH_COOKIE)?.value : undefined;
  const session = await getSession();
  if (!session) {
    const qs = fresh ? `new=${encodeURIComponent(fresh)}` : "";
    redirect(loginUrl(`/start${qs ? `?${qs}` : ""}`));
  }
  const [orgs, invites] = await Promise.all([listOrgs(), myInvitations()]);
  if (orgs.length > 0 && !fresh) redirect("/app");
  return (
    <>
      <header className="appbar">
        <a className="appbar-brand" href={orgs.length > 0 ? "/app" : "/"} aria-label="clave home"><BrandMark size={18} />clave</a>
        <span className="appbar-who" style={{ marginLeft: "auto" }}>{session.name || session.email}</span>
        <a className="appbar-link" href={logoutUrl("/")}>Sign out</a>
      </header>
      <main className="app-empty">
        <h1>{orgs.length > 0 ? "New org" : "Create your org"}</h1>
        <p>Name your org and you are in.</p>
        {invites.length > 0 && (
          <section className="app-invites">
            <h2>Or join an org that invited you</h2>
            <MyInvitations invitations={invites} />
          </section>
        )}
        <OrgCreateForm error={error} message={message} sample={process.env.DEMO_MODE === "1"} />
      </main>
    </>
  );
}
