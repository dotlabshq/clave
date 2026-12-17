// Ayarlar › Projects: project'ler ağaç sırasıyla; her biri kendi Project settings sayfasına açılır (ADR-0013). Herkes görür;
// yazma sayfada (owner, admin, project lead).
import { activeOrg } from "@/lib/orgs";
import { loadProjects, projectTree } from "@/lib/projects";
import "../plan/setup.css";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const org = await activeOrg();
  if (!org) return null;
  const projects = projectTree((await loadProjects()).filter((p) => !p.archived));
  const name = Object.fromEntries(projects.map((p) => [p.id, p.name]));
  return (
    <div className="setup">
      <header className="settings-head">
        <h1>Projects</h1>
        <p>Each project has its own settings: lead, default reviewer, approvers, who asks and handoffs may go to, and a freeze for risky steps. A sub-project takes what it leaves empty from its parent.</p>
      </header>
      <section className="setup-sec">
        {projects.length === 0 && <p className="setup-empty">No projects yet. Owners and admins add them in Settings › Plan.</p>}
        <ul className="setup-list">
          {projects.map((p) => (
            <li key={p.id} className={p.parent ? "setup-sub" : undefined}>
              <a href={`/app/settings/projects/${encodeURIComponent(p.id)}`}><b>{p.parent ? `${name[p.parent] ?? p.parent} / ${p.name}` : p.name}</b></a>
              {p.freeze && <span className="setup-frozen" title={p.freeze.reason}>frozen</span>}
              {p.sub && <span className="setup-meta">{p.sub}</span>}
              <code>{p.id}</code>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
