// Ayarlar › Kişiler: org'un üyeleri ve bekleyen davetleri. Düz HTML formları → POST
// /app/settings/people/save → API /people → org-service. Kim neyi yapabilir org-service'in kararı;
// sayfa yalnız yönetemeyenlere formları göstermez.
// REALM_PAGES=1 (#173): ekran org-service'in /org/<slug>/members sayfası; burası oraya yönlendirir.
import { redirect } from "next/navigation";
import { ROLE, activeOrg } from "@/lib/orgs";
import { loadPeople } from "@/lib/people";
import { orgPagePath, realmPages } from "@/lib/realm";
import { getSession } from "@/lib/session";
import "../plan/setup.css";

export const dynamic = "force-dynamic";

const OK: Record<string, string> = {
  invite: "Invitation created. No email is sent: share the address and the sign-in link with the person yourself.",
  revoke: "Invitation revoked.", role: "Role changed.", remove: "Member removed.",
};
const ROLES = ["owner", "admin", "member", "viewer"] as const;
const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function Op({ op, id }: { op: string; id?: string }) {
  return (<><input type="hidden" name="op" value={op} />{id !== undefined && <input type="hidden" name="id" value={id} />}</>);
}

export default async function PeopleSettings({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ ok, error }, org, session] = await Promise.all([searchParams, activeOrg(), getSession()]);
  if (!org) return null;
  if (realmPages()) redirect(orgPagePath("members", { org: org.slug, returnTo: "/app/settings" }));
  const p = await loadPeople();
  // Oturumun subject'i giriş adı olabilir (iam id değil); kendini e-postayla da tanı.
  const isMe = (m: { user_id: string; email?: string }) => m.user_id === session?.subject || (!!m.email && m.email === session?.email);
  return (
    <div className="setup">
      <header className="settings-head">
        <h1>People</h1>
        <p>Members of {org.name} and pending invitations. An invitation matches by email: when the person signs in with that address, they see and accept it.</p>
      </header>
      {ok && OK[ok] && <p className="setup-msg ok" role="status">{OK[ok]}</p>}
      {error && <p className="setup-msg err" role="alert">{error}</p>}

      <section id="members" className="setup-sec">
        <h2>Members <span className="setup-count">{p.members.length}</span></h2>
        <ul className="setup-list">
          {p.members.map((m) => (
            <li key={m.user_id}>
              <b>{m.name || m.email || "Unknown name"}</b>
              <span className="setup-meta">{m.email && m.name ? m.email : ""}{isMe(m) ? " · you" : ""}</span>
              <span className="setup-role">{ROLE[m.role] ?? m.role}</span>
              {p.manage && (
                <details>
                  <summary>Edit</summary>
                  <form className="setup-form" method="post" action="/app/settings/people/save">
                    <Op op="role" id={m.user_id} />
                    <label>Role
                      <select name="role" defaultValue={m.role}>{ROLES.map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select>
                    </label>
                    <button className="app-btn">Save role</button>
                  </form>
                  <form className="setup-form" method="post" action="/app/settings/people/save">
                    <Op op="remove" id={m.user_id} />
                    <button className="setup-danger">{isMe(m) ? "Leave the org" : "Remove from the org"}</button>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>

      {p.manage && (
        <section id="invitations" className="setup-sec">
          <h2>Invitations <span className="setup-count">{p.invitations.length}</span></h2>
          <p className="setup-hint">Invitations don't expire; they wait until revoked or accepted. Inviting the same address with another role replaces the old invitation.</p>
          {p.invitations.length === 0 && <p className="setup-empty">No pending invitations.</p>}
          <ul className="setup-list">
            {p.invitations.map((i) => (
              <li key={i.id}>
                <b>{i.email}</b>
                <span className="setup-meta">{ROLE[i.role] ?? i.role} · {day(i.created_at)}{i.invited_by_name || i.invited_by_email ? ` · invited by ${i.invited_by_name || i.invited_by_email}` : ""}</span>
                <form className="setup-inline" method="post" action="/app/settings/people/save">
                  <Op op="revoke" id={i.id} />
                  <button className="setup-link">Revoke</button>
                </form>
              </li>
            ))}
          </ul>
          <form className="setup-form" method="post" action="/app/settings/people/save">
            <Op op="invite" />
            <label className="wide">Email<input name="email" type="email" required placeholder="ada@example.com" /></label>
            <label>Role
              <select name="role" defaultValue="member">{ROLES.filter((r) => r !== "owner").map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select>
            </label>
            <button className="app-btn">Invite</button>
          </form>
        </section>
      )}
    </div>
  );
}
