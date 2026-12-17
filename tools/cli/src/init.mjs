// `clave init` (0.4, #174): bu repoyu clave'e bağlar, kişinin kendi kimliğiyle (cihaz girişi): org → proje → AGENTS.md
// bloğu (`clave_session_start { project, as }`). Token basmaz, klasöre özel MCP girişi yazmaz: MCP bağlantısı OAuth'tur,
// makine başına bir kez (Claude Code plugin'i ya da adresiyle eklenen sunucu, /mcp › Authenticate; varsayılan agent orada
// seçilir). Eski kurulum (agent token'lı `clave-*` sunucular, .env.clave, eski araç adları) bulunursa blok yenilenir ve
// kaldırılacaklar söylenir. `clave add unit|project`: var olan kuruluma parça ekler (sahip/yönetici).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { ApiError, client, urls } from "./http.mjs";
import { deviceLogin, openBrowser } from "./login.mjs";
import { prompter } from "./prompt.mjs";
import { mcpJsonServers } from "./config.mjs";
import { block, isCurrent, readBlock, targetFile, upsert } from "./agentsmd.mjs";

// iam'ın agent adı kuralı (baseworks 0.11).
const NAME = /^[a-z][a-z0-9-]{0,31}$/;
const MANAGERS = new Set(["owner", "admin"]);

/** git remote → "github.com/owner/repo"; remote yoksa klasör adı. */
export function repoOf(cwd, run = spawnSync) {
  const r = run("git", ["config", "--get", "remote.origin.url"], { cwd, encoding: "utf8" });
  const raw = !r.error && r.status === 0 ? String(r.stdout).trim() : "";
  const m = raw.match(/^(?:https?:\/\/|ssh:\/\/)?(?:[^@/]+@)?([^/:]+)[/:](.+?)(?:\.git)?\/?$/);
  return { remote: m ? `${m[1]}/${m[2]}` : "", name: m ? basename(m[2]) : basename(cwd) };
}

export function matchProject(projects, repo) {
  const live = projects.filter((p) => !p.archived);
  const norm = (s) => String(s ?? "").toLowerCase().replace(/\.git$/, "").replace(/\/+$/, "");
  return live.find((p) => repo.remote && p.repo && (norm(repo.remote).endsWith(norm(p.repo)) || norm(p.repo).endsWith(norm(repo.remote))))
    ?? live.find((p) => p.key === repo.name.toLowerCase() || norm(p.name) === norm(repo.name)) ?? null;
}

/**
 * Bu repoda clave kurulumu: AGENTS.md/CLAUDE.md bloğu, eski `clave-*` sunucuları (.mcp.json) ve .env.clave.
 * `current`: blok yeni biçimde (OAuth, `clave_*` araçları); değilse init onu yeniler.
 */
export function existingSetup(cwd) {
  const file = targetFile(cwd), fromBlock = readBlock(file)
  const servers = [...new Set([...(fromBlock?.servers ?? []), ...mcpJsonServers(cwd)])]
  const envFile = existsSync(join(cwd, ".env.clave"))
  if (!fromBlock && !servers.length && !envFile) return null
  return { project: fromBlock?.project ?? "", as: fromBlock?.as ?? "", servers, envFile, current: !!fromBlock && isCurrent(file) && !servers.length && !envFile }
}

/** Giriş ve org seçimi; her komutun ortak başı. `manage`: sahip/yönetici gerekir. */
async function session(opts, { manage = false } = {}) {
  const { site = "https://clave.one", open = true, yes = false, log = (s) => console.log(s), fetchImpl = fetch, loginInterval } = opts;
  const u = urls(site);
  const ask = opts.prompter ?? prompter({ yes });
  const token = opts.token ?? await deviceLogin({ auth: u.auth, log, open: open ? openBrowser : null, fetchImpl, ...(loginInterval ? { interval: loginInterval } : {}) });
  const me = client({ api: u.api, token, fetchImpl });
  const { orgs } = await me("GET", "/orgs");
  const usable = orgs.filter((o) => o.role !== "viewer" && (!manage || MANAGERS.has(o.role)));
  if (usable.length === 0) {
    if (!orgs.length) throw new Error(`You have no org yet. Create one at ${u.site}/start, then run this again.`);
    throw new Error(manage ? "This needs an owner or admin of the org; ask one to run it." : "You are a viewer in every org; ask an owner or admin for the member role.");
  }
  const pick = opts.org ? usable.find((o) => o.slug === opts.org || o.id === opts.org) : null;
  if (opts.org && !pick) throw new Error(`No org "${opts.org}" where you are ${manage ? "owner or admin" : "a member"}.`);
  const org = pick ?? await ask.choose("Org", usable.map((o) => ({ label: `${o.name} (${o.slug})`, ...o })));
  const call = client({ api: u.api, token, org: org.slug, fetchImpl });
  log(`Org: ${org.name}`);
  return { u, ask, log, org, call, manager: MANAGERS.has(org.role) };
}

/** Yeni proje (sahip/yönetici): ilk iş koluna, bu klasörün git remote'uyla. */
async function newProject({ call, setup, repo, name, repoUrl }) {
  const lines = setup.lines.filter((l) => !l.archived)
  return (await call("POST", "/setup/projects", { name, repo: repoUrl ?? repo.remote, line: lines[0]?.key ?? "" })).key
}

/** Bağlanma adımları: makine başına bir kez, token'sız. */
function connectSteps(u, as, log) {
  log(`\nConnect your AI client once per machine (no token):`)
  log(`  Claude Code:   /plugin marketplace add dotlabshq/clave   then   /plugin install clave@dotlabs-clave`)
  log(`  Codex:         codex plugin marketplace add dotlabshq/clave   then   codex plugin add clave@clave-local`)
  log(`  Antigravity:   agy plugin install https://github.com/dotlabshq/clave/tree/main/plugins/antigravity`)
  log(`  or any client: claude mcp add --transport http --scope user clave ${u.mcp}`)
  log(`Then authenticate (Claude Code: /mcp → clave → Authenticate; Codex: codex mcp login clave; Antigravity: Skills & Customizations): sign in, pick the org, read and write, and the default agent "${as}".`)
}

export async function init(opts) {
  const { cwd = process.cwd(), run = spawnSync } = opts
  const done = existingSetup(cwd)
  if (done?.current) {
    throw new Error(`This repository is already set up (project ${done.project}${done.as ? `, as ${done.as}` : ""}). To add a unit or project to the plan: clave add unit|project <name> (owner or admin).`)
  }
  const { u, ask, log, org, call, manager } = await session(opts)
  try {
    // Proje: blokta yazan, --project, repo'dan eşleşen ya da yeni (yeni açmak sahip/yönetici işi).
    const setup = await call("GET", "/setup")
    const repo = repoOf(cwd, run)
    const wanted = opts.project ?? (done?.project || undefined)
    let project = wanted ? setup.projects.find((p) => p.key === wanted) : matchProject(setup.projects, repo)
    if (wanted && !project) throw new Error(`No project "${wanted}" in ${org.name}.`)
    if (project && !wanted && !(await ask.confirm(`Use project "${project.name}" (${project.key})?`, true))) project = null
    if (!project) {
      if (!manager) throw new Error(`No project for this repository in ${org.name}. Ask an owner or admin to run: clave add project ${repo.name}`)
      const name = await ask.ask("New project name", repo.name)
      project = { key: await newProject({ call, setup, repo, name }), name }
      log(`Project created: ${name} (${project.key})`)
    } else log(`Project: ${project.name} (${project.key})`)
    if (!setup.lines.some((l) => !l.archived) || !setup.goals.some((g) => !g.archived)) {
      log(`Tip: the plan has no business line or goal yet. Finish it at ${u.site}/app/welcome`)
    }

    // Kimin agent'ı olarak: takım adı (iam'da ilk kullanımda açılır; org onay isteyebilir).
    const units = setup.units.filter((x) => !x.archived)
    const guess = (done?.as || units[0]?.key?.replace(/-.*$/, "") || "software").toLowerCase()
    const as = (opts.as ?? await ask.ask("Work as (your team or agent name)", guess)).trim().toLowerCase()
    if (!NAME.test(as)) throw new Error(`"${as}" is not a valid agent name: a lowercase letter, then up to 31 letters, digits or dashes.`)
    log(`Sessions here work as your agent ${as}@<your handle> (created the first time${manager ? "" : "; your org may ask an owner or admin to approve it"}).`)

    const file = targetFile(cwd)
    if (done || await ask.confirm(`Add the clave block to ${basename(file)}?`, true)) {
      log(`${basename(file)} ${upsert(file, block({ project: project.key, site: u.site, as }))}.`)
    }
    if (done?.servers.length || done?.envFile) {
      log(`\nThe old setup goes (agent tokens stop working at the switch):`)
      for (const s of done.servers) log(`  claude mcp remove ${s}   (and its entry in .mcp.json, if any)`)
      if (done.envFile) log(`  delete .env.clave (it holds tokens; never commit it)`)
    }
    connectSteps(u, as, log)
    log(`Then start a new session here; its first call is clave_session_start { project: "${project.key}", as: "${as}" }.`)
    return { org: org.slug, project: project.key, as, migrated: !!done }
  } finally {
    ask.close?.()
  }
}

/** `clave add unit|project <name>`: var olan kuruluma ekler (sahip/yönetici). Agent eklenmez: ilk oturumda kendiliğinden açılır. */
export async function add(kind, name, opts) {
  const { cwd = process.cwd(), run = spawnSync } = opts
  if (kind === "agent") throw new Error("Agents are not added any more: an agent comes into being at its first clave_session_start { as }. Connect once per machine with the clave plugin or /mcp → clave → Authenticate.")
  if (!["unit", "project"].includes(kind)) throw new Error(`clave add: what to add is unit or project (got "${kind ?? ""}")`)
  if (!name) throw new Error(`clave add ${kind}: give it a name`)
  const { ask, log, org, call } = await session(opts, { manage: true })
  try {
    if (kind === "unit") {
      const { key } = await call("POST", "/setup/units", { name })
      log(`Unit created: ${name} (${key}).`)
      return { org: org.slug, unit: key }
    }
    const setup = await call("GET", "/setup")
    const repo = repoOf(cwd, run)
    const key = await newProject({ call, setup, repo, name, repoUrl: opts.repo })
    log(`Project created: ${name} (${key})${(opts.repo ?? repo.remote) ? ` for ${opts.repo ?? repo.remote}` : ""}. People run clave init in that repository.`)
    return { org: org.slug, project: key }
  } finally {
    ask.close?.()
  }
}

/** API hatasını kullanıcının diline çevirir (bin). */
export function explain(e) {
  if (e instanceof ApiError && e.status === 403) return `${e.message} (this needs an owner or admin)`;
  return e.message;
}
