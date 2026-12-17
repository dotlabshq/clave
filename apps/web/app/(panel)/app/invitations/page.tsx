// Davetlerin: sana gelen bekleyen davetler (org-service, e-postana göre).
// REALM_PAGES=1 (#173): ekran org-service'in /org/invitations sayfası; kabul edilen org'la /app/org'a döner.
import { redirect } from "next/navigation";
import { MyInvitations } from "@/components/MyInvitations";
import { myInvitations } from "@/lib/people";
import { orgPagePath, realmPages } from "@/lib/realm";

export const dynamic = "force-dynamic";

export default async function InvitationsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  if (realmPages()) redirect(orgPagePath("invitations-to-me", { returnTo: "/app/org" }));
  const [{ ok, error }, invitations] = await Promise.all([searchParams, myInvitations()]);
  return (
    <main className="invites-page">
      <h1>Invitations</h1>
      <p className="invites-hint">When someone invites you to an org by your email address, it shows up here.</p>
      {ok === "decline" && <p className="invites-msg ok" role="status">Invitation declined.</p>}
      {error && <p className="invites-msg err" role="alert">{error}</p>}
      <MyInvitations invitations={invitations} />
      <a className="invites-back" href="/app">← Back to the plan</a>
    </main>
  );
}
