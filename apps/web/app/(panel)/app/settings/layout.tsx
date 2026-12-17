// Ayarlar: solda bölümler, sağda seçili bölüm. Plan yalnız sahip/yöneticiye; Agent'lar üyeye de (kendininkiler).
import { settingsLinks } from "@/lib/extensions";
import { activeOrg } from "@/lib/orgs";
import { accountPagePath, orgPagePath, realmPages } from "@/lib/realm";
import { canEdit } from "@/lib/setup";
import { SettingsNav, type Group } from "./SettingsNav";
import "./settings.css";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const org = await activeOrg();
  if (!org) return null; // üst layout org yok ekranını gösterir
  const editor = canEdit(org.role);
  // Eklentilerin bağlantıları (ör. barındırılan serviste Billing), izni olana; self-host'ta yok.
  const ext = await settingsLinks();
  // REALM_PAGES=1 (#173): Ayarlar tek merkez. clave'in kendi bölümleri (Plan) ve realm'in sayfaları (Organization:
  // org-service, Account: iam-service) aynı listede; ↗ olanlar realm sayfasını açar, dönüş buraya.
  const back = "/app/settings";
  const groups: Group[] = realmPages()
    ? [
        {
          heading: "Plan",
          items: [
            ...(editor ? [{ href: "/app/settings/plan", label: "Plan" }] : []),
            { href: "/app/settings/projects", label: "Projects" },
            ...(org.role !== "viewer" ? [{ href: "/app/settings/agents", label: "Agents in this org" }] : []),
            ...ext,
            ...(editor ? [{ href: "/app/settings/data", label: "Data" }] : []),
          ],
        },
        {
          heading: "Organization",
          items: [
            { href: orgPagePath("members", { org: org.slug, returnTo: back }), label: "Members and roles", external: true },
            { href: orgPagePath("invitations", { org: org.slug, returnTo: back }), label: "Invitations", external: true },
            { href: orgPagePath("settings", { org: org.slug, returnTo: back }), label: "Organization settings", external: true },
            { href: accountPagePath("keys", { returnTo: back }), label: "Organization keys", external: true },
          ],
        },
        {
          heading: "Account",
          items: [
            { href: accountPagePath("profile", { returnTo: back }), label: "Profile", external: true },
            { href: accountPagePath("tokens", { returnTo: back }), label: "Personal API tokens", external: true },
            { href: accountPagePath("agents", { returnTo: back }), label: "My agents", external: true },
          ],
        },
      ]
    : [{
        items: [
          { href: "/app/settings/org", label: "Org" },
          ...(editor ? [{ href: "/app/settings/plan", label: "Plan" }] : []),
          { href: "/app/settings/projects", label: "Projects" },
          { href: "/app/settings/people", label: "People" },
          ...(org.role !== "viewer" ? [{ href: "/app/settings/agents", label: "Agents" }] : []),
          { href: "/app/settings/tokens", label: "Access tokens" },
          ...ext,
        ],
      }];
  return (
    <div className="settings">
      <aside className="settings-side">
        <a className="settings-back" href="/app">← Back to the plan</a>
        <div className="settings-org">{org.name}</div>
        <SettingsNav groups={groups} />
      </aside>
      <main className="settings-main">{children}</main>
    </div>
  );
}
