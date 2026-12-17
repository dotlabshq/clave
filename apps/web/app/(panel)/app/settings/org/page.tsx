// Ayarlar › Org: aktif org'un kimliği ve senin rolün; sahip/yönetici yedeği indirir (ADR-0009). Ad değiştirme ve
// org silme sonraki adımda.
// REALM_PAGES=1 (#173): ad ve kimlik org-service'in /org/<slug>/settings sayfasında, yedek Ayarlar › Data'da.
import { redirect } from "next/navigation";
import { ROLE, activeOrg } from "@/lib/orgs";
import { orgPagePath, realmPages } from "@/lib/realm";
import { canEdit } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function OrgSettings() {
  const org = await activeOrg();
  if (!org) return null;
  if (realmPages()) redirect(orgPagePath("settings", { org: org.slug, returnTo: "/app/settings" }));
  return (
    <div className="settings-page">
      <header className="settings-head">
        <h1>Org</h1>
        <p>To switch to another org or create a new one, click the org name in the top bar.</p>
      </header>
      <dl className="settings-dl">
        <dt>Name</dt><dd>{org.name}</dd>
        <dt>Slug</dt><dd><code>{org.slug}</code></dd>
        <dt>Your role</dt><dd>{ROLE[org.role] ?? org.role}</dd>
        {org.sample && (<><dt>Data</dt><dd>Sample plan: people and numbers are fictional.</dd></>)}
      </dl>
      {canEdit(org.role) && (
        <section className="settings-section">
          <h2>Backup</h2>
          <p>
            Downloads the whole org (calendar, setup, items, journal, runs, summaries) as one JSON file. People and
            tokens are not included. To restore, pick the file when you create a new org.
          </p>
          <a className="app-btn" href="/app/backup" download>Download backup</a>
        </section>
      )}
    </div>
  );
}
