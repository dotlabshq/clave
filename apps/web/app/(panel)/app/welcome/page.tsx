// Kurulum sihirbazı: yeni bir org'un planını adım adım kurar (iş kolu → birim → hedef → proje → label → ekip).
// Durum tutmaz: hangi adımın bittiği kurulum verisinden okunur (loadSetup), yeni olay ya da tablo yok.
// Formlar Ayarlar › Plan'ın kayıt rotasına gider (`back` ile buraya döner); yalnız sahip/yönetici.
import { redirect } from "next/navigation";
import { activeOrg } from "@/lib/orgs";
import { orgPagePath, realmPages } from "@/lib/realm";
import { getSession } from "@/lib/session";
import { canEdit, loadDefaultLabels, loadLabels, loadSetup, type Setup } from "@/lib/setup";
import "./wizard.css";

export const dynamic = "force-dynamic";

type Step = "welcome" | "lines" | "units" | "goals" | "projects" | "labels" | "team" | "done";
const STEPS: Array<{ id: Step; label: string; required?: boolean }> = [
  { id: "welcome", label: "Welcome" },
  { id: "lines", label: "Business lines", required: true },
  { id: "units", label: "Units", required: true },
  { id: "goals", label: "Goals", required: true },
  { id: "projects", label: "Projects" },
  { id: "labels", label: "Labels" },
  { id: "team", label: "People & agents" },
  { id: "done", label: "Done" },
];

const SAVE = "/app/settings/plan/save";

const OK: Record<string, string> = {
  "line-add": "Business line added.",
  "unit-add": "Unit added.",
  "goal-add": "Goal added.",
  "project-add": "Project added.",
  "label-defaults": "Starter labels added.",
};

/** Adımın şartı: zorunlu adımlarda en az bir kayıt. */
function filled(s: Setup, id: Step): boolean {
  if (id === "lines") return s.lines.some((l) => !l.archived);
  if (id === "units") return s.units.some((u) => !u.archived);
  if (id === "goals") return s.goals.some((g) => !g.archived);
  return true;
}

/** Tek tıkla eklenen öneri: aynı kayıt formu, alanları gizli. */
function Suggest({ op, back, fields, label, taken }: { op: string; back: string; fields: Record<string, string>; label: string; taken: boolean }) {
  if (taken) return null;
  return (
    <form method="post" action={SAVE} className="wz-chip-form">
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="back" value={back} />
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button className="wz-chip">+ {label}</button>
    </form>
  );
}

function Why({ children }: { children: React.ReactNode }) {
  return <aside className="wz-why"><span className="wz-why-label">Why</span>{children}</aside>;
}

export default async function Welcome({ searchParams }: { searchParams: Promise<{ step?: string; ok?: string; error?: string }> }) {
  const [{ step: want, ok, error }, org, session] = await Promise.all([searchParams, activeOrg(), getSession()]);
  if (!org) redirect("/start");
  if (!canEdit(org.role)) redirect("/app");
  const [s, labelRows, defaults] = await Promise.all([loadSetup(), loadLabels().catch(() => []), loadDefaultLabels()]);
  const liveLabels = labelRows.filter((l) => !l.archived);
  const step: Step = STEPS.some((x) => x.id === want) ? (want as Step) : "welcome";
  const i = STEPS.findIndex((x) => x.id === step);
  const prev = STEPS[i - 1], next = STEPS[i + 1];
  // Zorunlu bir adım eksikse ilerisine geçilmez: ilk eksik adıma dön.
  const firstMissing = STEPS.find((x) => x.required && !filled(s, x.id));
  if (firstMissing && i > STEPS.findIndex((x) => x.id === firstMissing.id)) redirect(`/app/welcome?step=${firstMissing.id}`);
  const back = `/app/welcome?step=${step}`;
  const lines = s.lines.filter((l) => !l.archived);
  const units = s.units.filter((u) => !u.archived);
  const thisYear = String(new Date().getUTCFullYear());
  const fy = s.years.some((y) => y.fy === thisYear) ? thisYear : s.years[0]?.fy ?? thisYear;
  const goals = s.goals.filter((g) => !g.archived);
  const projects = s.projects.filter((p) => !p.archived);
  const me = session?.name || session?.email || "";
  const has = (list: Array<{ name?: string; title?: string }>, name: string) => list.some((x) => (x.name ?? x.title ?? "").toLowerCase() === name.toLowerCase());
  const canNext = filled(s, step);

  return (
    <main className="wz">
      <ol className="wz-steps" aria-label="Setup steps">
        {STEPS.map((x, n) => {
          const done = n < i || (x.required && filled(s, x.id) && n !== i);
          return (
            <li key={x.id} aria-current={x.id === step ? "step" : undefined} className={done ? "done" : ""}>
              <span className="wz-dot">{done ? "✓" : n + 1}</span>
              <span>{x.label}</span>
            </li>
          );
        })}
      </ol>

      <section className="wz-card">
        {ok && OK[ok] && <p className="wz-msg ok" role="status">{OK[ok]}</p>}
        {error && <p className="wz-msg err" role="alert">{error}</p>}

        {step === "welcome" && (
          <>
            <h1>Set up {org.name}</h1>
            <p className="wz-lead">clave is your company plan, from the year down to a single task. People and AI agents take work from the same plan, ask for approval on risky steps and leave evidence when they finish.</p>
            <p>A few short steps give the plan its shape: the areas of the company, the teams that own work, and what this year is for. It takes about two minutes, and everything can be changed later in Settings › Plan.</p>
            <ul className="wz-list">
              <li><b>Calendar</b> <span>{s.years.map((y) => y.fy).join(", ") || thisYear} with quarters Q1–Q4, already set up for you.</span></li>
            </ul>
          </>
        )}

        {step === "lines" && (
          <>
            <h1>Business lines</h1>
            <p className="wz-lead">The big areas of your company. Each one becomes a row of the plan map.</p>
            <Why>Goals and projects hang under a business line, so the map can show progress per area of the company. Start with one or two; a small company can use a single line.</Why>
            <List items={lines.map((l) => ({ key: l.key, title: l.name, meta: l.sub }))} empty="No business lines yet." />
            <div className="wz-chips">
              {["Product", "Engineering", "Sales", "Operations"].map((n) => (
                <Suggest key={n} op="line-add" back={back} fields={{ name: n, sub: "" }} label={n} taken={has(lines, n)} />
              ))}
            </div>
            <form method="post" action={SAVE} className="wz-form">
              <input type="hidden" name="op" value="line-add" />
              <input type="hidden" name="back" value={back} />
              <label>Name<input name="name" required minLength={2} maxLength={60} placeholder="e.g. Infrastructure" /></label>
              <label>Description<input name="sub" maxLength={120} placeholder="Short scope (optional)" /></label>
              <button className="app-btn">Add business line</button>
            </form>
          </>
        )}

        {step === "units" && (
          <>
            <h1>Units</h1>
            <p className="wz-lead">The teams that own work. Every item belongs to one unit.</p>
            <Why>A unit says who is responsible. Its lead reviews finished work and is asked when an agent needs approval, and boards and filters can show one team&apos;s work. You can add members now or later.</Why>
            <List items={units.map((u) => ({ key: u.key, title: u.name, meta: u.lead ? `lead ${u.lead}` : "" }))} empty="No units yet." />
            <div className="wz-chips">
              {["Core team", "Product", "Engineering"].map((n) => (
                <Suggest key={n} op="unit-add" back={back} fields={{ name: n, lead: me, members: "" }} label={n} taken={has(units, n)} />
              ))}
            </div>
            <form method="post" action={SAVE} className="wz-form">
              <input type="hidden" name="op" value="unit-add" />
              <input type="hidden" name="back" value={back} />
              <label>Name<input name="name" required minLength={2} maxLength={60} placeholder="e.g. Platform" /></label>
              <label>Lead<input name="lead" maxLength={60} defaultValue={me} /></label>
              <label className="wide">Team (comma-separated, optional)<input name="members" placeholder="Ada L., Grace H." /></label>
              <button className="app-btn">Add unit</button>
            </form>
          </>
        )}

        {step === "goals" && (
          <>
            <h1>Goals for {fy}</h1>
            <p className="wz-lead">What this year is for. Items link to a goal, and the goal&apos;s progress comes from them.</p>
            <Why>Goals turn a list of tasks into a plan: they show on the map under each business line, summaries roll up to them, and agents can see why an item matters. One or two clear goals are enough to start.</Why>
            <List items={goals.map((g) => ({ key: `${g.fy}/${g.key}`, title: g.title, meta: [lines.find((l) => l.key === g.line)?.name ?? g.line, g.unit && (units.find((u) => u.key === g.unit)?.name ?? g.unit)].filter(Boolean).join(" · ") }))} empty="No goals yet." />
            {lines.length > 0 && (
              <div className="wz-chips">
                {["Ship the first version", "Win the first 10 customers", "Halve support response time"].map((t) => (
                  <Suggest key={t} op="goal-add" back={back} fields={{ fy, line: lines[0]!.key, title: t }} label={t} taken={has(goals, t)} />
                ))}
              </div>
            )}
            <form method="post" action={SAVE} className="wz-form">
              <input type="hidden" name="op" value="goal-add" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="fy" value={fy} />
              <label className="wide">Goal<input name="title" required minLength={2} maxLength={140} placeholder="e.g. Grow yearly revenue by 20%" /></label>
              <label>Business line
                <select name="line">{lines.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select>
              </label>
              <label>Owner unit <span className="wz-opt">optional</span>
                <select name="unit" defaultValue=""><option value="">No owner</option>{units.map((u) => <option key={u.key} value={u.key}>{u.name}</option>)}</select>
              </label>
              <label className="wide">Target <span className="wz-opt">optional</span><input name="target" maxLength={140} placeholder="How it is measured, e.g. 30 paying orgs" /></label>
              <button className="app-btn">Add goal</button>
            </form>
          </>
        )}

        {step === "projects" && (
          <>
            <h1>Projects <span className="wz-opt">optional</span></h1>
            <p className="wz-lead">A product, service or repository the work is about.</p>
            <Why>Projects let you and your agents filter the plan to one codebase or product. An agent working in a repository uses its project key, and each project can have its own brief, memory and rules. Skip this if you are not sure yet.</Why>
            <List items={projects.map((p) => ({ key: p.key, title: p.name, meta: [p.key, p.repo].filter(Boolean).join(" · ") }))} empty="No projects yet." />
            <form method="post" action={SAVE} className="wz-form">
              <input type="hidden" name="op" value="project-add" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="parent" value="" />
              <label>Name<input name="name" required minLength={2} maxLength={60} placeholder="e.g. api" /></label>
              <label>Business line
                <select name="line" defaultValue={lines[0]?.key ?? ""}>
                  <option value="">None</option>
                  {lines.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
                </select>
              </label>
              <label>Repository<input name="repo" maxLength={200} placeholder="github.com/acme/api (optional)" /></label>
              <label>Description<input name="sub" maxLength={120} placeholder="Short scope (optional)" /></label>
              <button className="app-btn">Add project</button>
            </form>
          </>
        )}

        {step === "labels" && (
          <>
            <h1>Labels <span className="wz-opt">optional</span></h1>
            <p className="wz-lead">Tags that classify items across projects and teams: kind::bug, env::prod, urgent.</p>
            <Why>Labels let people and agents filter and route work: a board of open bugs, everything that touches production, what waits on a customer. An item carries one label per scope (kind::, env::). They never grant access. Start with the defaults and change them in Settings › Plan any time.</Why>
            <List items={liveLabels.map((l) => ({ key: l.key, title: l.key, meta: l.description }))} empty="No labels yet." />
            <form method="post" action={SAVE} className="wz-form">
              <input type="hidden" name="op" value="label-defaults" />
              <input type="hidden" name="back" value={back} />
              <p className="wz-empty wide">Starter labels: {defaults.labels.map((l) => l.key).join(", ")}. Only the missing ones are added.</p>
              <label className="wide"><span><input type="checkbox" name="area" /> Also example area labels ({defaults.area.map((l) => l.key).join(", ")})</span></label>
              <button className="app-btn">Add starter labels</button>
            </form>
          </>
        )}

        {step === "team" && (
          <>
            <h1>People &amp; agents <span className="wz-opt">optional</span></h1>
            <p className="wz-lead">Bring in the people and the AI agents who will work the plan.</p>
            <Why>People approve risky steps and review finished work; agents claim items, report progress and leave evidence. Both work on the same plan, so everyone sees the same state.</Why>
            <div className="wz-cards">
              <a className="wz-tile" href={realmPages() ? orgPagePath("members", { org: org.slug, returnTo: back }) : "/app/settings/people"}><b>Invite people</b><span>Add teammates by email and give them a role.</span></a>
              <a className="wz-tile" href="/app/settings/agents"><b>Add an agent</b><span>Create an agent account and its token for MCP.</span></a>
              <a className="wz-tile" href="/getting-started-ai.md" target="_blank" rel="noreferrer"><b>Connect your AI</b><span>Give your coding agent getting-started-ai.md; it sets itself up.</span></a>
            </div>
          </>
        )}

        {step === "done" && (
          <>
            <h1>{org.name} is ready</h1>
            <p className="wz-lead">Your plan has {lines.length} business line{lines.length === 1 ? "" : "s"}, {units.length} unit{units.length === 1 ? "" : "s"} and {goals.length} goal{goals.length === 1 ? "" : "s"}.</p>
            <p>Open the map to add the first items, or let an agent do it: it can create items under your goals and claim them. Everything you set up here lives in Settings › Plan.</p>
          </>
        )}

        <nav className="wz-nav">
          {prev ? <a className="wz-back" href={`/app/welcome?step=${prev.id}`}>← Back</a> : <span />}
          <span className="wz-nav-end">
            {step !== "done" && <a className="wz-skip" href="/app">Skip setup for now</a>}
            {step === "done" ? (
              <a className="app-btn" href="/app">Open the plan</a>
            ) : canNext && next ? (
              <a className="app-btn" href={`/app/welcome?step=${next.id}`}>Next →</a>
            ) : (
              <span className="app-btn wz-disabled" aria-disabled="true" title="Add at least one to continue">Next →</span>
            )}
          </span>
        </nav>
      </section>
    </main>
  );
}

function List({ items, empty }: { items: Array<{ key: string; title: string; meta?: string }>; empty: string }) {
  if (items.length === 0) return <p className="wz-empty">{empty}</p>;
  return (
    <ul className="wz-items">
      {items.map((x) => <li key={x.key}><b>{x.title}</b>{x.meta ? <span>{x.meta}</span> : null}</li>)}
    </ul>
  );
}
