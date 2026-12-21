// Ayarlar › Plan: takvim, birimler, iş kolları, projeler (ADR-0006, sub-project ADR-0012), label'lar (ADR-0012), hedefler. Düz HTML formları (JS gerekmez), her biri
// POST /app/settings/plan/save → API /setup. Düzenleme ve arşiv satırın altındaki <details> içinde; silme yok, arşiv var
// (ADR-0008): arşivdekiler bölümün altında "Arşiv (N)" listesinde, oradan geri alınır.
import { activeOrg } from "@/lib/orgs";
import { canEdit, loadDefaultLabels, loadLabels, loadOpenCounts, loadSetup, type Setup } from "@/lib/setup";
import "./setup.css";

export const dynamic = "force-dynamic";

const OK: Record<string, string> = {
  "year-add": "Year added to the calendar.", "unit-add": "Unit added.", "unit-edit": "Unit updated.",
  "line-add": "Business line added.", "line-edit": "Business line updated.", "goal-add": "Goal added.", "goal-edit": "Goal updated.", "goal-measure": "Measurement recorded.",
  "project-add": "Project added.", "project-edit": "Project updated.", "label-add": "Label added.", "label-edit": "Label updated.",
  "label-archive": "Label archived.", "label-restore": "Label restored.",
  "unit-archive": "Unit archived.", "line-archive": "Business line archived.", "project-archive": "Project archived.", "goal-archive": "Goal archived.",
  "unit-restore": "Unit restored.", "line-restore": "Business line restored.", "project-restore": "Project restored.", "goal-restore": "Goal restored.",
};

type Kind = "unit" | "line" | "project" | "goal" | "label";

// Dönem bitişi dahil değil (calendar.ts): gösterirken bir gün geri, "1 Oca–31 Mar".
const fmt = (iso: string, back = 0) =>
  new Date(Date.parse(iso) - back * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function Op({ op, keyValue }: { op: string; keyValue?: string }) {
  return (
    <>
      <input type="hidden" name="op" value={op} />
      {keyValue !== undefined && <input type="hidden" name="key" value={keyValue} />}
    </>
  );
}

/** Satırın arşiv formu. `block` varsa düğme kapalı ve neden yazılı; birimin açık işleri için hedef birim seçilir. */
function Archive({ kind, keyValue, fy, block, open = 0, moveTo = [] }: {
  kind: Kind; keyValue: string; fy?: string; block?: string; open?: number; moveTo?: Array<{ key: string; name: string }>;
}) {
  return (
    <form className="setup-form setup-arch-form" method="post" action="/app/settings/plan/save">
      <Op op={`${kind}-archive`} keyValue={keyValue} />
      {fy && <input type="hidden" name="fy" value={fy} />}
      {open > 0 && kind === "unit" && (
        <label>Move {open} open {open === 1 ? "item" : "items"} to
          <select name="moveTo" required defaultValue="">
            <option value="" disabled>Pick a unit</option>
            {moveTo.map((u) => <option key={u.key} value={u.key}>{u.name}</option>)}
          </select>
        </label>
      )}
      <button className="setup-danger" disabled={!!block}>Archive</button>
      <span className="setup-meta">{block ?? "Nothing is deleted; it leaves the map and pickers and can be restored from the archive."}</span>
    </form>
  );
}

/** Hedefin isteğe bağlı alanları (ADR-0014): sahip birim, ölçü, açıklama. */
type Measure = { unit: string; start: number; target: number } | null;
const fmtN = (n: number) => new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(n);

function GoalExtras({ units, unit = "", target = "", description = "", measure = null }: { units: Array<{ key: string; name: string }>; unit?: string; target?: string; description?: string; measure?: Measure }) {
  return (
    <>
      <label>Owner unit
        <select name="unit" defaultValue={unit}>
          <option value="">No owner</option>
          {units.map((u) => <option key={u.key} value={u.key}>{u.name}</option>)}
        </select>
      </label>
      <label className="wide">Target<input name="target" maxLength={140} defaultValue={target} placeholder="How it is measured, e.g. 30 paying orgs (optional)" /></label>
      <label className="wide">Description<input name="description" maxLength={500} defaultValue={description} placeholder="Why it matters, what it covers (optional)" /></label>
      <fieldset className="wide setup-measure">
        <legend>Numeric measure <span className="setup-meta">optional: with it, progress comes from measurements instead of closed items</span></legend>
        <label>Measured in<input name="m_unit" maxLength={16} defaultValue={measure?.unit ?? ""} placeholder="orgs, %, GW" /></label>
        <label>Start value<input name="m_start" type="number" step="any" defaultValue={measure ? measure.start : ""} placeholder="0" /></label>
        <label>Target value<input name="m_target" type="number" step="any" defaultValue={measure ? measure.target : ""} placeholder="Empty: no numeric measure" /></label>
      </fieldset>
    </>
  );
}

function Archived({ kind, rows }: { kind: Kind; rows: Array<{ key: string; label: string; meta?: string; fy?: string }> }) {
  if (!rows.length) return null;
  return (
    <details className="setup-archived">
      <summary>Archive ({rows.length})</summary>
      <ul className="setup-list">
        {rows.map((r) => (
          <li key={`${r.fy ?? ""}/${r.key}`}>
            <b>{r.label}</b>{r.meta && <span className="setup-meta">{r.meta}</span>}<code>{r.key}</code>
            <form className="setup-inline" method="post" action="/app/settings/plan/save">
              <Op op={`${kind}-restore`} keyValue={r.key} />
              {r.fy && <input type="hidden" name="fy" value={r.fy} />}
              <button className="setup-link">Restore</button>
            </form>
          </li>
        ))}
      </ul>
      <p className="setup-hint">Adding a new record with an archived name gives it a -2 key; to bring the same record back, restore it.</p>
    </details>
  );
}

const plural = (n: number, what: string) => `${n} ${what}`;

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; n?: string }> }) {
  const [{ ok, error, n }, org] = await Promise.all([searchParams, activeOrg()]);
  if (!org) return null; // layout org yok ekranını gösterir
  if (!canEdit(org.role)) {
    return (
      <div className="settings-empty">
        <h1>Owners and admins set up the plan</h1>
        <p>Your role in {org.name} doesn't allow changes here.</p>
      </div>
    );
  }
  const [s, open, labels, defaults] = await Promise.all([loadSetup(), loadOpenCounts(), loadLabels(), loadDefaultLabels()]);
  const live = <T extends { archived: boolean }>(xs: T[]) => xs.filter((x) => !x.archived);
  const gone = <T extends { archived: boolean }>(xs: T[]) => xs.filter((x) => x.archived);
  const liveLines = live(s.lines);
  // Seçicide arşivdeki iş kolu yok; kaydın zaten taşıdığı değer görünür kalır.
  const lineOpts = (cur?: string | null) => s.lines.filter((l) => !l.archived || l.key === cur);
  const thisYear = String(new Date().getUTCFullYear());
  const nextYear = String(Math.max(Number(thisYear), ...s.years.map((y) => Number(y.fy))) + (s.years.length ? 1 : 0));
  const lineName = Object.fromEntries(s.lines.map((l) => [l.key, l.name]));
  const unitName = Object.fromEntries(s.units.map((u) => [u.key, u.name]));
  // Hedefin sahip birimi (ADR-0014): arşivlenmemiş birimler, düzenlemede o anki birim arşivli olsa da listede kalır.
  const unitOpts = (cur?: string) => s.units.filter((u) => !u.archived || u.key === cur);
  // Sub-project (ADR-0012): derinlik 2. Parent adayı: arşivlenmemiş, top-level, kendisi değil; mevcut parent arşivdeyse de görünür.
  const projectName = Object.fromEntries(s.projects.map((p) => [p.key, p.name]));
  const subsOf = (key: string) => s.projects.filter((p) => p.parent === key && !p.archived).length;
  const parentOpts = (self: string, cur: string | null) => s.projects.filter((p) => !p.parent && p.key !== self && (!p.archived || p.key === cur));
  const projectTree = (arr: Setup["projects"]) => {
    const ids = new Set(arr.map((p) => p.key));
    return arr.filter((p) => !p.parent || !ids.has(p.parent)).flatMap((t) => [t, ...arr.filter((p) => p.parent === t.key)]);
  };

  return (
    <div className="setup">
      <header className="settings-head">
        <h1>Plan</h1>
        <p>Set up business lines and units first, then projects and the goals for each year. Keys come from the name and never change.</p>
      </header>
      {ok && OK[ok] && <p className="setup-msg ok" role="status">{OK[ok]}</p>}
      {ok === "label-defaults" && <p className="setup-msg ok" role="status">{Number(n) > 0 ? `${n} default label${n === "1" ? "" : "s"} added.` : "All default labels are already there."}</p>}
      {error && <p className="setup-msg err" role="alert">{error}</p>}

      <section id="calendar" className="setup-sec">
        <h2>Calendar</h2>
        <p className="setup-hint">Each year has Q1–Q4 by default. Custom periods (for example a fiscal year starting in April) come later.</p>
        {s.years.length === 0 && <p className="setup-empty">No years yet: add one before adding goals and items.</p>}
        <ul className="setup-list">
          {s.years.map((y) => (
            <li key={y.fy}>
              <b>{y.fy}</b>
              <span className="setup-meta">{y.periods.map((p) => `${p.label} ${fmt(p.start)}–${fmt(p.end, 1)}`).join(" · ")}</span>
            </li>
          ))}
        </ul>
        <form className="setup-form" method="post" action="/app/settings/plan/save">
          <Op op="year-add" />
          <label>Year<input name="fy" inputMode="numeric" pattern="[0-9]{4}" required defaultValue={nextYear} /></label>
          <button className="app-btn">Add year</button>
        </form>
      </section>

      <section id="business-lines" className="setup-sec">
        <h2>Business lines</h2>
        <p className="setup-hint">The rows of the map. Goals belong to a business line.</p>
        {liveLines.length === 0 && <p className="setup-empty">No business lines yet.</p>}
        <ul className="setup-list">
          {liveLines.map((l) => {
            const g = s.goals.filter((x) => x.line === l.key && !x.archived).length, p = s.projects.filter((x) => x.line === l.key && !x.archived).length;
            return (
            <li key={l.key}>
              <b>{l.name}</b><span className="setup-meta">{l.sub}</span><code>{l.key}</code>
              <details>
                <summary>Edit</summary>
                <form className="setup-form" method="post" action="/app/settings/plan/save">
                  <Op op="line-edit" keyValue={l.key} />
                  <label>Name<input name="name" required minLength={2} maxLength={60} defaultValue={l.name} /></label>
                  <label>Description<input name="sub" maxLength={120} defaultValue={l.sub} /></label>
                  <button className="app-btn">Save</button>
                </form>
                <Archive kind="line" keyValue={l.key}
                  block={g || p ? `${[g && plural(g, "goal"), p && plural(p, "project")].filter(Boolean).join(" and ")} attached; archive them first.` : undefined} />
              </details>
            </li>
            );
          })}
        </ul>
        <Archived kind="line" rows={gone(s.lines).map((l) => ({ key: l.key, label: l.name, meta: l.sub }))} />
        <form className="setup-form" method="post" action="/app/settings/plan/save">
          <Op op="line-add" />
          <label>Name<input name="name" required minLength={2} maxLength={60} placeholder="e.g. Infrastructure" /></label>
          <label>Description<input name="sub" maxLength={120} placeholder="Short scope (optional)" /></label>
          <button className="app-btn">Add business line</button>
        </form>
      </section>

      <section id="units" className="setup-sec">
        <h2>Units</h2>
        <p className="setup-hint">Items belong to a unit; the lead and team show up when assigning. The lead reviews agent work by default.</p>
        {live(s.units).length === 0 && <p className="setup-empty">No units yet.</p>}
        <ul className="setup-list">
          {live(s.units).map((u) => (
            <li key={u.key}>
              <b>{u.name}</b>
              <span className="setup-meta">{u.lead ? `Lead: ${u.lead}` : "No lead"}{u.members.length ? ` · ${plural(u.members.length, u.members.length === 1 ? "person" : "people")}` : ""}</span>
              <code>{u.key}</code>
              <details>
                <summary>Edit</summary>
                <form className="setup-form" method="post" action="/app/settings/plan/save">
                  <Op op="unit-edit" keyValue={u.key} />
                  <label>Name<input name="name" required minLength={2} maxLength={60} defaultValue={u.name} /></label>
                  <label>Lead<input name="lead" maxLength={60} defaultValue={u.lead} /></label>
                  <label className="wide">Team (comma-separated)<input name="members" defaultValue={u.members.join(", ")} /></label>
                  <button className="app-btn">Save</button>
                </form>
                <Archive kind="unit" keyValue={u.key} open={open.unit[u.key] ?? 0}
                  moveTo={live(s.units).filter((x) => x.key !== u.key)}
                  block={(open.unit[u.key] ?? 0) > 0 && live(s.units).length < 2 ? "There is no other unit to move the open items to." : undefined} />
              </details>
            </li>
          ))}
        </ul>
        <Archived kind="unit" rows={gone(s.units).map((u) => ({ key: u.key, label: u.name, meta: u.lead ? `Lead: ${u.lead}` : undefined }))} />
        <form className="setup-form" method="post" action="/app/settings/plan/save">
          <Op op="unit-add" />
          <label>Name<input name="name" required minLength={2} maxLength={60} placeholder="e.g. Product" /></label>
          <label>Lead<input name="lead" maxLength={60} placeholder="Full name" /></label>
          <label className="wide">Team (comma-separated)<input name="members" placeholder="Ada L., Grace H." /></label>
          <button className="app-btn">Add unit</button>
        </form>
      </section>

      <section id="projects" className="setup-sec">
        <h2>Projects</h2>
        <p className="setup-hint">Where the work happens: a product, a service, a repository or anything else you plan. With a business line, items without a goal show up there on the map. A project can sit under one parent project (one level deep); filtering by the parent includes its sub-projects. An agent in a repository pulls its work with the project key from AGENTS.md.</p>
        {live(s.projects).length === 0 && <p className="setup-empty">No projects yet.</p>}
        <ul className="setup-list">
          {projectTree(live(s.projects)).map((p) => (
            <li key={p.key} className={p.parent ? "setup-sub" : undefined}>
              <b>{p.parent ? `${projectName[p.parent] ?? p.parent} / ${p.name}` : p.name}</b>
              <span className="setup-meta">{[p.line ? lineName[p.line] ?? p.line : p.parent ? "Business line from the parent" : "No business line", p.repo, p.sub].filter(Boolean).join(" · ")}</span>
              <code>{p.key}</code>
              <a className="setup-link" href={`/app/settings/projects/${encodeURIComponent(p.key)}`}>Project settings</a>
              <details>
                <summary>Edit</summary>
                <form className="setup-form" method="post" action="/app/settings/plan/save">
                  <Op op="project-edit" keyValue={p.key} />
                  <label>Name<input name="name" required minLength={2} maxLength={60} defaultValue={p.name} /></label>
                  <label>Description<input name="sub" maxLength={120} defaultValue={p.sub} /></label>
                  <label>Business line
                    <select name="line" defaultValue={p.line ?? ""}>
                      <option value="">— none</option>
                      {lineOpts(p.line).map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
                    </select>
                  </label>
                  <label>Repository<input name="repo" maxLength={200} defaultValue={p.repo ?? ""} /></label>
                  {subsOf(p.key) ? <input type="hidden" name="parent" value="" /> : (
                    <label>Parent project
                      <select name="parent" defaultValue={p.parent ?? ""}>
                        <option value="">— none (top level)</option>
                        {parentOpts(p.key, p.parent).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
                      </select>
                    </label>
                  )}
                  <button className="app-btn">Save</button>
                </form>
                <Archive kind="project" keyValue={p.key}
                  block={subsOf(p.key) ? `${plural(subsOf(p.key), "sub-project")}; archive them first.`
                    : open.project[p.key] ? `${plural(open.project[p.key]!, open.project[p.key] === 1 ? "open item" : "open items")}; move them to another project or close them first.` : undefined} />
              </details>
            </li>
          ))}
        </ul>
        <Archived kind="project" rows={gone(s.projects).map((p) => ({ key: p.key, label: p.name, meta: p.sub }))} />
        <form className="setup-form" method="post" action="/app/settings/plan/save">
          <Op op="project-add" />
          <label>Name<input name="name" required minLength={2} maxLength={60} placeholder="e.g. api" /></label>
          <label>Description<input name="sub" maxLength={120} placeholder="Short scope (optional)" /></label>
          <label>Business line
            <select name="line" defaultValue="">
              <option value="">— none</option>
              {liveLines.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
            </select>
          </label>
          <label>Repository<input name="repo" maxLength={200} placeholder="services/api (optional)" /></label>
          <label>Parent project
            <select name="parent" defaultValue="">
              <option value="">— none (top level)</option>
              {parentOpts("", null).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
            </select>
          </label>
          <button className="app-btn">Add project</button>
        </form>
      </section>

      <section id="labels" className="setup-sec">
        <h2>Labels</h2>
        <p className="setup-hint">Labels classify items across projects and teams: kind::bug, area::billing, env::prod. The part before the last :: is the scope, and an item carries one label per scope (adding kind::incident replaces kind::bug). Labels filter and route work; they never grant access.</p>
        {live(labels).length === 0 && <p className="setup-empty">No labels yet.</p>}
        <ul className="setup-list">
          {live(labels).map((l) => (
            <li key={l.key}>
              <b className="setup-label" style={l.color ? { borderColor: l.color, color: l.color } : undefined}>{l.key}</b>
              {l.description && <span className="setup-meta">{l.description}</span>}
              <details>
                <summary>Edit</summary>
                <form className="setup-form" method="post" action="/app/settings/plan/save">
                  <Op op="label-edit" keyValue={l.key} />
                  <label>Color<input name="color" type="color" defaultValue={l.color || "#888888"} /></label>
                  <label>Description<input name="description" maxLength={200} defaultValue={l.description} /></label>
                  <button className="app-btn">Save</button>
                </form>
                <Archive kind="label" keyValue={l.key} />
              </details>
            </li>
          ))}
        </ul>
        <Archived kind="label" rows={gone(labels).map((l) => ({ key: l.key, label: l.key, meta: l.description }))} />
        <form className="setup-form" method="post" action="/app/settings/plan/save">
          <Op op="label-defaults" />
          <p className="setup-hint wide">Default labels: {defaults.labels.map((l) => l.key).join(", ")}. Only the missing ones are added; existing and archived labels stay as they are.</p>
          <label className="setup-check"><input type="checkbox" name="area" /> Also example area labels ({defaults.area.map((l) => l.key).join(", ")})</label>
          <button className="app-btn">Load default labels</button>
        </form>
        <form className="setup-form" method="post" action="/app/settings/plan/save">
          <Op op="label-add" />
          <label>Key<input name="key" required maxLength={60} pattern="[a-z0-9][a-z0-9\-]*(::[a-z0-9][a-z0-9\-]*)*" placeholder="kind::bug" /></label>
          <label>Color<input name="color" type="color" defaultValue="#888888" /></label>
          <label>Description<input name="description" maxLength={200} placeholder="Optional" /></label>
          <button className="app-btn">Add label</button>
        </form>
      </section>

      <section id="goals" className="setup-sec">
        <h2>Goals</h2>
        <p className="setup-hint">Each goal belongs to a year and a business line. They show up as the year's goals on the map; items link to them. The owner unit, target and description are optional: who answers for the goal and how it is measured.</p>
        {s.years.length === 0 || liveLines.length === 0 ? (
          <p className="setup-empty">Goals need at least one year and one business line.</p>
        ) : (
          <>
            {s.years.map((y) => {
              const goals = live(s.goals).filter((g) => g.fy === y.fy);
              return (
                <div key={y.fy} className="setup-year">
                  <h3>{y.fy}</h3>
                  {goals.length === 0 && <p className="setup-empty">No goals for this year.</p>}
                  <ul className="setup-list">
                    {goals.map((g) => (
                      <li key={g.key}>
                        <b>{g.title}</b><span className="setup-meta">{[lineName[g.line] ?? g.line, g.unit && `owner ${unitName[g.unit] ?? g.unit}`, g.target && `target: ${g.target}`,
                          g.measure && (open.measured[`${g.fy}/${g.key}`]?.value != null
                            ? `measured ${fmtN(open.measured[`${g.fy}/${g.key}`]!.value!)} / ${fmtN(g.measure.target)} ${g.measure.unit} (${open.measured[`${g.fy}/${g.key}`]!.progress}%)`
                            : `measure ${fmtN(g.measure.start)} → ${fmtN(g.measure.target)} ${g.measure.unit}, not measured yet`)].filter(Boolean).join(" · ")}</span><code>{g.key}</code>
                        {g.description && <p className="setup-hint">{g.description}</p>}
                        {g.measure && (
                          <details>
                            <summary>Record a measurement</summary>
                            <form className="setup-form" method="post" action="/app/settings/plan/save">
                              <Op op="goal-measure" keyValue={g.key} />
                              <input type="hidden" name="fy" value={g.fy} />
                              <label>Value{g.measure.unit ? ` (${g.measure.unit})` : ""}<input name="value" type="number" step="any" required /></label>
                              <label>Measured on<input name="at" type="date" /></label>
                              <label className="wide">Note<input name="note" maxLength={200} placeholder="Where the number comes from (optional)" /></label>
                              <button className="app-btn">Record</button>
                            </form>
                            <p className="setup-hint">A correction is a new measurement; the latest one sets the goal&apos;s progress. Agents record with <code>clave_measure_goal</code>.</p>
                          </details>
                        )}
                        <details>
                          <summary>Edit</summary>
                          <form className="setup-form" method="post" action="/app/settings/plan/save">
                            <Op op="goal-edit" keyValue={g.key} />
                            <input type="hidden" name="fy" value={g.fy} />
                            <label className="wide">Title<input name="title" required minLength={2} maxLength={140} defaultValue={g.title} /></label>
                            <label>Business line
                              <select name="line" defaultValue={g.line}>{lineOpts(g.line).map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select>
                            </label>
                            <GoalExtras units={unitOpts(g.unit)} unit={g.unit} target={g.target} description={g.description} measure={g.measure} />
                            <button className="app-btn">Save</button>
                          </form>
                          <Archive kind="goal" keyValue={g.key} fy={g.fy}
                            block={open.goal[`${g.fy}/${g.key}`] ? `${plural(open.goal[`${g.fy}/${g.key}`]!, open.goal[`${g.fy}/${g.key}`] === 1 ? "open item" : "open items")} linked to this goal; link them elsewhere or close them first.` : undefined} />
                        </details>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            <form className="setup-form" method="post" action="/app/settings/plan/save">
              <Op op="goal-add" />
              <label className="wide">Title<input name="title" required minLength={2} maxLength={140} placeholder="e.g. Grow yearly revenue by 20%" /></label>
              <label>Year
                <select name="fy" defaultValue={s.years.some((y) => y.fy === thisYear) ? thisYear : s.years[0]!.fy}>
                  {s.years.map((y) => <option key={y.fy} value={y.fy}>{y.fy}</option>)}
                </select>
              </label>
              <label>Business line
                <select name="line">{liveLines.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select>
              </label>
              <GoalExtras units={unitOpts()} />
              <button className="app-btn">Add goal</button>
            </form>
            <Archived kind="goal" rows={gone(s.goals).map((g) => ({ key: g.key, fy: g.fy, label: g.title, meta: `${g.fy} · ${lineName[g.line] ?? g.line}` }))} />
          </>
        )}
      </section>
    </div>
  );
}
