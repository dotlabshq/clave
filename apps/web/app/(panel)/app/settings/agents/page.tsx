// Ayarlar › Agent'lar (#174): plandaki agent'lar (birim, tür, açıklama) ve açık MCP oturumları. Agent'ın kimliği iam'ın
// (kişinin hesabında "Agents"), org'daki onayı ve askısı org-service'in (org'un Agents sekmesi); burada yalnız clave'in
// iş modeli. Sahip/yönetici herkesinkini görür, üye kendininkileri.
import { activeOrg } from "@/lib/orgs";
import { accountPagePath, orgPagePath, realmPages } from "@/lib/realm";
import { loadSetup } from "@/lib/setup";
import { KIND, loadAgents, when } from "@/lib/tokens";
import "../plan/setup.css";

export const dynamic = "force-dynamic";

const OK: Record<string, string> = {
  profile: "Saved.",
  end_session: "Session closed in the log.",
  remove: "Removed from the plan. The agent itself stays on the person's account; it returns to the plan at its next session.",
};

export default async function AgentSettings({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ ok, error }, org] = await Promise.all([searchParams, activeOrg()]);
  if (!org) return null;
  if (org.role === "viewer") {
    return <div className="settings-empty"><h1>Members work with agents</h1><p>Your role in {org.name} is viewer; ask an owner or admin for the member role.</p></div>;
  }
  const [{ agents, manage }, setup] = await Promise.all([loadAgents(), loadSetup()]);
  const unitName = Object.fromEntries(setup.units.map((u) => [u.key, u.name]));
  const back = "/app/settings/agents";
  const realm = realmPages();
  return (
    <div className="setup">
      <header className="settings-head">
        <h1>{manage ? "Agents" : "Your agents"}</h1>
        <p>An agent belongs to a person and owns work in the plan like one; its id is <code>name@handle</code> and everything it writes is recorded as <code>agent:&lt;id&gt;</code>.</p>
        <p><b>Nobody registers agents.</b> Connect clave to your AI client once (it asks you to sign in), then start each session with <code>clave_session_start {"{"} project, as: "&lt;team&gt;" {"}"}</code>: the session works as <code>&lt;team&gt;@your-handle</code>, created the first time. It appears here at its first session, where you give it a unit and a kind.</p>
        {realm && (
          <p>
            {manage && <><a href={orgPagePath("agents", { org: org.slug, returnTo: back })}>Approve or suspend agents in this organization ↗</a> · </>}
            <a href={accountPagePath("agents", { returnTo: back })}>Your agents and connections ↗</a>
          </p>
        )}
      </header>
      {ok && OK[ok] && <p className="setup-msg ok" role="status">{OK[ok]}</p>}
      {error && <p className="setup-msg err" role="alert">{error}</p>}

      {agents.length === 0 && <section className="setup-sec"><p className="setup-empty">{manage ? "No agents yet. They appear when a person's session starts with clave_session_start { as }." : "You have no agents yet. Start a session with clave_session_start { as: \"<team>\" } and it appears here."}</p></section>}
      {agents.map((a) => (
        <section key={a.id} className="setup-sec">
          <h2><code className="agent-name">{a.id}</code> <span className="setup-count">{KIND[a.kind] ?? a.kind}{a.unit ? ` · ${unitName[a.unit] ?? a.unit}` : ""}{a.capacity ? ` · capacity ${a.capacity}` : ""}{a.owner ? "" : " · no owner (from before agents belonged to people)"}</span></h2>
          {a.description && <p className="setup-hint">{a.description}</p>}
          <form className="setup-form" method="post" action="/app/settings/agents/save">
            <input type="hidden" name="op" value="profile" /><input type="hidden" name="agent" value={a.id} />
            <label>Unit
              <select name="unit" defaultValue={a.unit}><option value="">— none</option>{setup.units.map((u) => <option key={u.key} value={u.key}>{u.name}</option>)}</select>
            </label>
            <label>Kind
              <select name="kind" defaultValue={a.kind || "unit"}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
            <label className="wide">Description<input name="description" maxLength={300} defaultValue={a.description} placeholder="What does it do?" /></label>
            <label>Items at once<input name="capacity" type="number" min={1} max={999} step={1} defaultValue={a.capacity ?? ""} placeholder="Empty: no capacity" title="How many items this agent can carry at once; the System view shows its load against it. A guide, not a limit." /></label>
            <button className="app-btn">Save</button>
          </form>
          {manage && (
            <form className="setup-inline" method="post" action="/app/settings/agents/save">
              <input type="hidden" name="op" value="remove" /><input type="hidden" name="agent" value={a.id} />
              <button className="setup-link" formNoValidate title="Takes it out of the plan; it returns at its next session.">Remove from plan</button>
            </form>
          )}
          {a.sessions.length > 0 && (
            <ul className="setup-list">
              {a.sessions.map((s) => (
                <li key={s.id}>
                  <b>{s.live ? "Live session" : "Session (ended or server restarted)"}</b> <code title={s.id}>{s.id.slice(0, 8)}</code>
                  <span className="setup-meta">{s.project ? `project ${s.project} · ` : ""}{s.client ? `${s.client} · ` : ""}started {when(s.started_at)}{s.last_seen ? ` · last seen ${when(s.last_seen)}` : ""}</span>
                  {!s.live && (
                    <form className="setup-inline" method="post" action="/app/settings/agents/save">
                      <input type="hidden" name="op" value="end_session" /><input type="hidden" name="session" value={s.id} />
                      <button className="setup-link">Close in log</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      <p className="setup-hint">To stop a connection (a computer's AI client), revoke it on your account&apos;s Agents page; its sessions end within minutes.</p>
    </div>
  );
}
