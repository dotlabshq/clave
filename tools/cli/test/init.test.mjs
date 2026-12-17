// clave init ve add uçtan uca, sahte bir clave sunucusuna karşı (cihaz girişi + REST). 0.4 (#174): token yok, klasöre özel
// MCP girişi yok; blok `clave_session_start`, eski kurulum yenilenir.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { add, existingSetup, init, matchProject, repoOf } from "../src/init.mjs";
import { block, isCurrent, readBlock, upsert } from "../src/agentsmd.mjs";

function fakeClave({ role = "owner", projects = [], units = [] } = {}) {
  const state = { projects: [...projects], units: [...units], polls: 0, calls: [] };
  const server = http.createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const send = (s, o) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    const u = new URL(req.url, "http://x");
    state.calls.push(`${req.method} ${u.pathname}`);
    if (u.pathname === "/v1/auth/start") return send(200, { state: "s1", url: "http://x/approve?state=s1", expires_in: 600 });
    if (u.pathname === "/v1/auth/poll/s1") return send(200, ++state.polls < 2 ? { status: "pending" } : { status: "done", token: "jwt-person" });
    if (req.headers.authorization !== "Bearer jwt-person") return send(401, { error: "unauthorized" });
    const p = decodeURIComponent(u.pathname.replace(/^\/v1\/mcp/, "")), b = body ? JSON.parse(body) : {};
    if (p === "/orgs") return send(200, { orgs: [{ id: "o1", slug: "acme", name: "Acme", role }] });
    if (req.headers["x-org-id"] !== "acme") return send(403, { error: "forbidden" });
    const manager = role === "owner" || role === "admin";
    if (p === "/setup") return send(200, { years: [], lines: [{ key: "product", name: "Product" }], goals: [], units: state.units, projects: state.projects });
    if (p === "/setup/projects") { if (!manager) return send(403, { error: "forbidden", message: "Only owners and admins set up the plan" }); const key = b.name.toLowerCase(); state.projects.push({ key, name: b.name, repo: b.repo }); return send(201, { key }); }
    if (p === "/setup/units") { if (!manager) return send(403, { error: "forbidden", message: "Only owners and admins set up the plan" }); const key = b.name.toLowerCase().replace(/ /g, "-"); state.units.push({ key, name: b.name }); return send(201, { key }); }
    send(404, { error: "not_found" });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ state, server, site: `http://127.0.0.1:${server.address().port}` })));
}

const noGit = () => ({ status: 1, stdout: "" });
const quiet = { yes: true, open: false, loginInterval: 5, run: noGit };
const apiRepo = (cmd) => (cmd === "git" ? { status: 0, stdout: "git@github.com:acme/api.git\n" } : { status: 1 });

test("init: giriş → proje eşleşir → AGENTS.md bloğu (clave_session_start, as); token, .env.clave, .mcp.json yok; bağlanma adımları", async () => {
  const { state, server, site } = await fakeClave({ projects: [{ key: "api", name: "api", repo: "github.com/acme/api" }], units: [{ key: "software-development", name: "Software Development" }] });
  const cwd = mkdtempSync(join(tmpdir(), "clave-init-"));
  const out = [];
  try {
    const r = await init({ ...quiet, run: apiRepo, site, cwd, log: (s) => out.push(s) });
    assert.deepEqual(r, { org: "acme", project: "api", as: "software", migrated: false });
    assert.ok(!existsSync(join(cwd, ".env.clave")));
    assert.ok(!existsSync(join(cwd, ".mcp.json")));
    assert.ok(!state.calls.some((c) => c.includes("/agents")), "init asks nothing about agents");
    const f = join(cwd, "AGENTS.md");
    assert.deepEqual(readBlock(f), { project: "api", as: "software", servers: [] });
    assert.ok(isCurrent(f));
    assert.match(readFileSync(f, "utf8"), /clave_session_start \{ project: "api", as: "software" \}/);
    const text = out.join("\n");
    assert.match(text, /\/plugin install clave@dotlabs-clave/);
    assert.match(text, new RegExp(`claude mcp add --transport http --scope user clave ${site}/v1/mcp$`, "m"));
    assert.match(text, /default agent "software"/);
    assert.ok(!/bwt_|Authorization|token>/.test(text));
    assert.equal(existingSetup(cwd).current, true);
    await assert.rejects(init({ ...quiet, run: apiRepo, site, cwd, log: () => {} }), /already set up \(project api, as software\)/);
  } finally { server.close(); }
});

test("init: sahip yeni proje açar; üye projesiz repoda sahibe yollanır; geçersiz ad reddedilir", async () => {
  const owner = await fakeClave();
  const member = await fakeClave({ role: "member" });
  try {
    const cwd = mkdtempSync(join(tmpdir(), "c-"))
    const r = await init({ ...quiet, site: owner.site, cwd, as: "platform", log: () => {} });
    assert.equal(r.as, "platform");
    assert.equal(owner.state.projects.length, 1);
    await assert.rejects(init({ ...quiet, site: member.site, cwd: mkdtempSync(join(tmpdir(), "c-")), log: () => {} }), /Ask an owner or admin to run: clave add project/);
    await assert.rejects(init({ ...quiet, site: owner.site, cwd: mkdtempSync(join(tmpdir(), "c-")), as: "9lives", log: () => {} }), /not a valid agent name/);
  } finally { owner.server.close(); member.server.close(); }
});

test("init eski kurulumu yeniler: blok yeni biçime geçer, proje bloktan; clave-* sunucular ve .env.clave kaldırılacaklar listesinde", async () => {
  const { server, site } = await fakeClave({ projects: [{ key: "api", name: "api" }] });
  const cwd = mkdtempSync(join(tmpdir(), "c-old-"));
  const f = join(cwd, "AGENTS.md");
  writeFileSync(f, `# Repo\n\n<!-- clave:start -->\n## Task management: clave\n\n- clave project: api\n- MCP servers: \`clave-coder\`. Setup guide: x\n- Start every session with \`session_start { project: "api" }\`\n<!-- clave:end -->\n`);
  writeFileSync(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { "clave-coder": { type: "http", url: "x" }, other: {} } }));
  writeFileSync(join(cwd, ".env.clave"), "CLAVE_TOKEN_CODER=x\n");
  const out = [];
  try {
    const before = existingSetup(cwd);
    assert.deepEqual(before, { project: "api", as: "", servers: ["clave-coder"], envFile: true, current: false });
    const r = await init({ ...quiet, site, cwd, as: "software", log: (s) => out.push(s) });
    assert.deepEqual(r, { org: "acme", project: "api", as: "software", migrated: true });
    const s = readFileSync(f, "utf8");
    assert.match(s, /^# Repo/);
    assert.equal(s.match(/clave:start/g).length, 1);
    assert.match(s, /clave_session_start \{ project: "api", as: "software" \}/);
    assert.doesNotMatch(s, /clave-coder/);
    const text = out.join("\n");
    assert.match(text, /claude mcp remove clave-coder/);
    assert.match(text, /delete \.env\.clave/);
  } finally { server.close(); }
});

test("add: unit ve project sahip/yönetici işi, üye 403; agent eklenmez", async () => {
  const owner = await fakeClave();
  const member = await fakeClave({ role: "member" });
  try {
    assert.deepEqual(await add("unit", "Platform", { ...quiet, site: owner.site, log: () => {} }), { org: "acme", unit: "platform" });
    assert.deepEqual(await add("project", "Web", { ...quiet, site: owner.site, cwd: mkdtempSync(join(tmpdir(), "c-")), log: () => {} }), { org: "acme", project: "web" });
    await assert.rejects(add("unit", "X", { ...quiet, site: member.site, log: () => {} }), /owner or admin/);
    await assert.rejects(add("agent", "coder", { ...quiet, site: owner.site, log: () => {} }), /Agents are not added any more/);
  } finally { owner.server.close(); member.server.close(); }
});

test("repoOf ve matchProject", () => {
  const run = () => ({ status: 0, stdout: "https://github.com/dotlabshq/clave.one.git\n" });
  const repo = repoOf("/x/clave.one", run);
  assert.deepEqual(repo, { remote: "github.com/dotlabshq/clave.one", name: "clave.one" });
  assert.equal(matchProject([{ key: "clave", name: "clave", repo: "dotlabshq/clave.one" }], repo)?.key, "clave");
  assert.equal(matchProject([{ key: "x", name: "other" }], { remote: "", name: "x" })?.key, "x");
});

test("upsert bloğu yeniler, iki kez eklemez; readBlock okur", () => {
  const f = join(mkdtempSync(join(tmpdir(), "c-")), "AGENTS.md");
  writeFileSync(f, "# Repo\n");
  assert.equal(readBlock(f), null);
  upsert(f, block({ project: "a", site: "https://clave.one" }));
  upsert(f, block({ project: "c", site: "https://clave.one", as: "software" }));
  const t = readFileSync(f, "utf8");
  assert.equal(t.match(/clave:start/g).length, 1);
  assert.match(t, /^# Repo/);
  assert.match(t, /Work as: software/);
  assert.match(t, /clave_session_start \{ project: "c", as: "software" \}/);
  assert.deepEqual(readBlock(f), { project: "c", as: "software", servers: [] });
});
