// Project settings (ADR-0013 faz 1): bir project'in kendi ayarları ve etkin değerleri. Sub-project boş bıraktığı alanı parent'tan
// alır; her alanın yanında değerin nereden geldiği yazar. Düz HTML formları → POST ./save → API PUT /projects/:key/settings.
// Owner ve admin her alanı, project lead `lead` dışındakileri yazar; diğer üyeler okur. Brief ve memory (faz 3) project'in
// memory politikasına göre yazılır; agent'ların oturum başında okuduğu bağlam budur.
import { notFound } from "next/navigation";
import { activeOrg } from "@/lib/orgs";
import { canEdit as isAdmin } from "@/lib/setup";
import { loadProjectMemory, loadProjectSettings, loadProjects, type ProjectSettings } from "@/lib/projects";
import "../../plan/setup.css";

export const dynamic = "force-dynamic";

const OK: Record<string, string> = {
  people: "People saved.", targets: "Ask and handoff targets saved.", freeze: "Freeze saved.", memory: "Memory policy saved.", capacity: "Capacity saved.",
  brief: "Brief saved.", "mem-add": "Memory added.", "mem-verify": "Marked as still true.", "mem-forget": "Memory forgotten.", "mem-accept": "Rule accepted.",
};

const csv = (v: string[] | null | undefined) => (v ?? []).join(", ");
const shown = (v: string[] | string | null | undefined) => (Array.isArray(v) ? (v.length ? v.join(", ") : "—") : v || "—");

function Source({ s, field, parent }: { s: ProjectSettings; field: string; parent?: string }) {
  const f = s.from[field];
  if (f === "own") return null;
  return <span className="setup-meta">{f === "parent" ? `from ${parent ?? "the parent"}` : "default"}</span>;
}

function Op({ op }: { op: string }) {
  return <input type="hidden" name="op" value={op} />;
}

export default async function ProjectSettingsPage({ params, searchParams }: {
  params: Promise<{ key: string }>; searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const [{ key }, { ok, error }, org] = await Promise.all([params, searchParams, activeOrg()]);
  if (!org) return null;
  const [s, projects, mem] = await Promise.all([loadProjectSettings(key), loadProjects(), loadProjectMemory(key)]);
  if (!s) notFound();
  const name = Object.fromEntries(projects.map((p) => [p.id, p.name]));
  const me = projects.find((p) => p.id === key);
  const parentName = s.parent ? name[s.parent] ?? s.parent : undefined;
  const e = s.effective, own = s.own, edit = s.canEdit, admin = isAdmin(org.role);
  const action = `/app/settings/projects/${encodeURIComponent(key)}/save`;
  const until = e.freeze.until ? new Date(e.freeze.until).toISOString().slice(0, 16) : "";

  return (
    <div className="setup">
      <header className="settings-head">
        <a className="setup-link" href="/app/settings/projects">← Projects</a>
        <h1>{parentName ? `${parentName} / ` : ""}{me?.name ?? key} {e.frozen && <span className="setup-frozen">frozen</span>}</h1>
        <p>
          {me?.sub ? `${me.sub} · ` : ""}<code>{key}</code>
          {s.parent && <> · sub-project of <a href={`/app/settings/projects/${encodeURIComponent(s.parent)}`}>{parentName}</a>; empty fields come from there</>}
          {!edit && " · Read only: owners, admins and the project lead change these settings."}
        </p>
      </header>
      {ok && OK[ok] && <p className="setup-msg ok" role="status">{OK[ok]}</p>}
      {error && <p className="setup-msg err" role="alert">{error}</p>}

      <section id="people" className="setup-sec">
        <h2>People</h2>
        <p className="setup-hint">The lead can change these settings. The default reviewer gets agent work and questions when the item has no reviewer, before the unit lead. Approvers decide Class A (production, deletes, external publishing) and Class B (low confidence) requests; the first one gets them in the inbox. Leave a field empty to use the parent&apos;s value or the default.</p>
        <dl className="settings-dl">
          <dt>Lead</dt><dd>{shown(e.lead)} <Source s={s} field="lead" parent={parentName} /></dd>
          <dt>Default reviewer</dt><dd>{shown(e.reviewer)} <Source s={s} field="reviewer" parent={parentName} /></dd>
          <dt>Class A approvers</dt><dd>{shown(e.approvers.classA)} <Source s={s} field="approvers.classA" parent={parentName} /></dd>
          <dt>Class B approvers</dt><dd>{shown(e.approvers.classB)} <Source s={s} field="approvers.classB" parent={parentName} /></dd>
        </dl>
        {edit && (
          <details>
            <summary>Edit</summary>
            <form className="setup-form" method="post" action={action}>
              <Op op="people" />
              {admin && <label>Lead<input name="lead" maxLength={120} defaultValue={own.lead ?? ""} placeholder="Name, email or id" /></label>}
              <label>Default reviewer<input name="reviewer" maxLength={120} defaultValue={own.reviewer ?? ""} placeholder="Name, email or id" /></label>
              <label>Class A approvers<input name="classA" maxLength={600} defaultValue={csv(own.approvers.classA)} placeholder="Comma separated" /></label>
              <label>Class B approvers<input name="classB" maxLength={600} defaultValue={csv(own.approvers.classB)} placeholder="Comma separated" /></label>
              <button className="app-btn">Save</button>
            </form>
          </details>
        )}
      </section>

      <section id="targets" className="setup-sec">
        <h2>Ask and handoff</h2>
        <p className="setup-hint">People and agents that an agent may ask a question or hand an item to, in this project. Agents are written by name (for example infra). Empty means the item&apos;s reviewer or unit lead, and no handoff.</p>
        <dl className="settings-dl">
          <dt>Ask targets</dt><dd>{shown(e.askTargets)} <Source s={s} field="askTargets" parent={parentName} /></dd>
          <dt>Handoff targets</dt><dd>{shown(e.handoffTargets)} <Source s={s} field="handoffTargets" parent={parentName} /></dd>
        </dl>
        {edit && (
          <details>
            <summary>Edit</summary>
            <form className="setup-form" method="post" action={action}>
              <Op op="targets" />
              <label>Ask targets<input name="askTargets" maxLength={600} defaultValue={csv(own.askTargets)} placeholder="Comma separated people and agents" /></label>
              <label>Handoff targets<input name="handoffTargets" maxLength={600} defaultValue={csv(own.handoffTargets)} placeholder="Comma separated people and agents" /></label>
              <button className="app-btn">Save</button>
            </form>
          </details>
        )}
      </section>

      <section id="freeze" className="setup-sec">
        <h2>Freeze</h2>
        <p className="setup-hint">While a freeze is on, Class A requests on this project and its sub-projects are refused, so no agent asks to deploy, delete or publish. Agents see it in whoami. Use it for maintenance windows and release freezes.</p>
        <dl className="settings-dl">
          <dt>State</dt>
          <dd>
            {e.frozen ? `On: ${e.freeze.reason}${e.freeze.until ? ` · until ${new Date(e.freeze.until).toUTCString()}` : ""}` : "Off"}
            {" "}<Source s={s} field="freeze" parent={parentName} />
          </dd>
        </dl>
        {edit && (
          <form className="setup-form" method="post" action={action}>
            <Op op="freeze" />
            <label className="setup-check"><input type="checkbox" name="on" defaultChecked={!!own.freeze?.on} /> Freeze this project</label>
            <label>Reason<input name="reason" maxLength={200} defaultValue={own.freeze?.reason ?? ""} placeholder="Required when on, e.g. Nomad upgrade" /></label>
            <label>Lift automatically at (UTC)<input name="until" type="datetime-local" defaultValue={own.freeze?.until ? until : ""} /></label>
            {s.parent && <label className="setup-check"><input type="checkbox" name="inherit" /> Clear and use the parent&apos;s freeze</label>}
            <button className="app-btn">Save</button>
          </form>
        )}
      </section>

      <section id="capacity" className="setup-sec">
        <h2>Capacity</h2>
        <p className="setup-hint">How many items this project can carry at once. The System view and the board show the load against it: items in progress in the current period that are not waiting on a person. It is a guide, never a limit, and sub-projects do not inherit it; their items count here.</p>
        <dl className="settings-dl">
          <dt>Capacity</dt><dd>{e.capacity ?? "Not set"}</dd>
          {me?.load && <><dt>In work now</dt><dd>{me.load.used}{me.load.capacity ? ` of ${me.load.capacity} (${Math.round((100 * me.load.used) / me.load.capacity)}%)` : ""}</dd></>}
        </dl>
        {edit && (
          <form className="setup-form" method="post" action={action}>
            <Op op="capacity" />
            <label>Items at once<input name="capacity" type="number" min={1} max={999} step={1} defaultValue={own.capacity ?? ""} placeholder="Empty: no capacity" /></label>
            <button className="app-btn">Save</button>
          </form>
        )}
      </section>

      <section id="memory" className="setup-sec">
        <h2>Memory policy</h2>
        <p className="setup-hint">Who may write the brief and project memory (facts, gotchas, how-tos, decisions) that agents read at the start of a session. A rule written by an agent waits for the lead, an owner or an admin to accept it.</p>
        <dl className="settings-dl">
          <dt>Who writes</dt><dd>{e.memory.write} <Source s={s} field="memory" parent={parentName} /></dd>
          <dt>Rules need approval</dt><dd>{e.memory.rulesNeedApproval ? "yes" : "no"}</dd>
        </dl>
        {edit && (
          <form className="setup-form" method="post" action={action}>
            <Op op="memory" />
            <label>Who writes
              <select name="write" defaultValue={own.memory?.write ?? ""}>
                <option value="">— parent or default (members)</option>
                <option value="members">Members and agents</option>
                <option value="agents">Agents only</option>
                <option value="leads">Leads only</option>
              </select>
            </label>
            <button className="app-btn">Save</button>
          </form>
        )}
      </section>

      {mem && (
        <section id="brief" className="setup-sec">
          <h2>Brief</h2>
          <p className="setup-hint">What this project is, where it stands, how to run, test and deploy it, and what to watch out for. Agents read it at the start of every session (session_start). Never put secrets here.</p>
          {mem.brief ? (
            <>
              <pre className="setup-brief">{mem.brief.text}</pre>
              <span className="setup-meta">{mem.brief.inheritedFrom ? `From ${name[mem.brief.inheritedFrom] ?? mem.brief.inheritedFrom} · ` : ""}{mem.brief.by}, {new Date(mem.brief.at).toUTCString()}</span>
            </>
          ) : <p className="setup-empty">No brief yet.</p>}
          {mem.canWrite && (
            <details>
              <summary>{mem.brief && !mem.brief.inheritedFrom ? "Edit" : "Write a brief"}</summary>
              <form className="setup-form" method="post" action={action}>
                <Op op="brief" />
                <label>Brief<textarea name="text" rows={10} maxLength={4000} defaultValue={mem.brief && !mem.brief.inheritedFrom ? mem.brief.text : ""} /></label>
                <button className="app-btn">Save</button>
              </form>
            </details>
          )}
        </section>
      )}

      {mem && (
        <section id="memory-entries" className="setup-sec">
          <h2>Memory</h2>
          <p className="setup-hint">Facts, gotchas, how-tos, decisions and rules that people and agents leave for the next session. Rules steer agents: one written by an agent waits until the lead, an owner or an admin accepts it. Stale entries have not been confirmed for 30 days. {mem.note}</p>
          {mem.memories.length === 0 && <p className="setup-empty">No memory yet.</p>}
          <ul className="setup-list">
            {mem.memories.map((m) => (
              <li key={m.id}>
                <span className={`setup-kind k-${m.kind}`}>{m.kind}</span>
                {m.status === "proposed" && <span className="setup-frozen">proposed</span>}
                {m.stale && <span className="setup-meta">stale</span>}
                <span className="setup-memtext">{m.text}</span>
                <span className="setup-meta">{m.inherited ? `${name[m.project] ?? m.project} · ` : ""}{m.by}, {new Date(m.recordedAt).toISOString().slice(0, 10)}{m.refs.length ? ` · ${m.refs.join(", ")}` : ""}</span>
                {!m.inherited && (mem.canWrite || mem.canManage) && (
                  <span className="setup-inline">
                    {m.status === "proposed" && mem.canManage && (
                      <form method="post" action={action}><Op op="mem-accept" /><input type="hidden" name="id" value={m.id} /><button className="setup-link">Accept</button></form>
                    )}
                    {mem.canWrite && (
                      <form method="post" action={action}><Op op="mem-verify" /><input type="hidden" name="id" value={m.id} /><button className="setup-link">Still true</button></form>
                    )}
                    <form method="post" action={action}><Op op="mem-forget" /><input type="hidden" name="id" value={m.id} /><button className="setup-link">Forget</button></form>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {mem.canWrite && (
            <form className="setup-form" method="post" action={action}>
              <Op op="mem-add" />
              <label>Kind
                <select name="kind" defaultValue="fact">
                  <option value="fact">Fact</option><option value="gotcha">Gotcha</option><option value="howto">How-to</option>
                  <option value="decision">Decision</option><option value="rule">Rule</option>
                </select>
              </label>
              <label>Text<textarea name="text" rows={3} maxLength={1000} required placeholder="One thing, in a sentence or two" /></label>
              <label>Refs<input name="refs" maxLength={600} placeholder="#94, commit, URL (comma separated, optional)" /></label>
              <button className="app-btn">Add memory</button>
            </form>
          )}
        </section>
      )}

      {s.subProjects.length > 0 && (
        <section id="sub-projects" className="setup-sec">
          <h2>Sub-projects</h2>
          <ul className="setup-list">
            {s.subProjects.map((k) => <li key={k}><a href={`/app/settings/projects/${encodeURIComponent(k)}`}><b>{name[k] ?? k}</b></a><code>{k}</code></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
