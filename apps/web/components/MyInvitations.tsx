// Girenin bekleyen davetleri: kabul / ret. Hem "Davetlerin" sayfasında hem hiç org'u olmayanın boş
// ekranında. Formlar POST /app/invitations/act → API /invitations → org-service.
import { LegalNote } from "@/components/LegalNote";
import { ROLE } from "@/lib/orgs";
import type { Invitation } from "@/lib/people";

export function MyInvitations({ invitations }: { invitations: Invitation[] }) {
  if (invitations.length === 0) return <p className="invites-empty">You have no pending invitations.</p>;
  return (
    <ul className="invites">
      {invitations.map((i) => (
        <li key={i.id}>
          <div>
            <b>{i.org_name ?? i.org_slug ?? "An org"}</b>
            <span>as {ROLE[i.role] ?? i.role}{i.invited_by_name || i.invited_by_email ? ` · invited by ${i.invited_by_name || i.invited_by_email}` : ""}</span>
          </div>
          <form method="post" action="/app/invitations/act">
            <input type="hidden" name="id" value={i.id} />
            <input type="hidden" name="org" value={i.org_slug ?? ""} />
            <button className="app-btn" name="op" value="accept">Accept</button>
            <button className="invites-decline" name="op" value="decline">Decline</button>
          </form>
        </li>
      ))}
      <li className="invites-legal">
        <p className="app-note"><LegalNote action="accepting" /></p>
      </li>
    </ul>
  );
}
