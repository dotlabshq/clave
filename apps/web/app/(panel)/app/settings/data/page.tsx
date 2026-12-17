// Ayarlar › Data (#173): org'un plan verisinin yedeği (ADR-0009). Org'un adı ve kimliği realm'in org ayarlarında
// (org-service sayfası); clave'de yalnız clave'in verisi kalır. Yedek sahip/yöneticiye.
import { activeOrg } from "@/lib/orgs";
import { canEdit } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function DataSettings() {
  const org = await activeOrg();
  if (!org) return null;
  return (
    <div className="settings-page">
      <header className="settings-head">
        <h1>Data</h1>
        <p>{org.name}&apos;s plan in clave: back it up, or start a new org from a backup.</p>
      </header>
      {canEdit(org.role) ? (
        <section className="settings-section">
          <h2>Backup</h2>
          <p>
            Downloads the whole plan (calendar, setup, items, journal, runs, summaries) as one JSON file. People,
            members and tokens are not included: they belong to the organization and your account. To restore, pick
            the file when you create a new org.
          </p>
          <a className="app-btn" href="/app/backup" download>Download backup</a>
        </section>
      ) : (
        <p className="settings-empty">Only owners and admins download a backup.</p>
      )}
    </div>
  );
}
