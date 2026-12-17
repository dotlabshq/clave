#!/usr/bin/env node
// clave CLI: `clave init` bu repoyu clave'e bağlar (giriş, proje, AGENTS.md bloğu; token yok, #174);
// `clave add unit|project <ad>` var olan kuruluma ekler.
import { readFileSync } from "node:fs";
import { add, explain, init } from "../src/init.mjs";

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const has = (name) => args.includes(`--${name}`);
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const help = `clave ${version}: connect this repository to clave (https://clave.one)

Usage: npx @dotlabshq/clave init [options]
       npx @dotlabshq/clave add unit <name>       (owner or admin)
       npx @dotlabshq/clave add project <name>    (owner or admin; repo = this folder's git remote)

  init signs you in through the browser, picks the org and the project, and
  writes the clave block to AGENTS.md: sessions here start with
  clave_session_start { project, as } and work as your agent <as>@<your handle>.
  It issues no token. Your AI client connects once per machine with sign-in:
  the clave plugin for Claude Code, or the MCP URL in any client, then
  /mcp → clave → Authenticate. Run init again in a repository set up by an
  older version: it rewrites the block and lists what to remove (clave-*
  servers, .env.clave).

Options:
  --org <slug>          Org to use (default: ask)
  --project <key>       Existing project key (default: match this repository)
  --as <name>           The team or agent name you work as (default: ask)
  --repo <remote>       add project: repository instead of this folder's remote
  --yes                 Accept the defaults without asking
  --no-open             Don't open the browser; print the sign-in link only
  --url <site>          clave site (default: https://clave.one)
  -h, --help            This help
  -v, --version         The version`;

if (has("help") || args.includes("-h") || args.length === 0) { console.log(help); process.exit(0); }
if (has("version") || args.includes("-v")) { console.log(version); process.exit(0); }
const common = {
  site: flag("url") ?? process.env.CLAVE_URL ?? "https://clave.one",
  org: flag("org"), project: flag("project"),
  yes: has("yes"), open: !has("no-open"),
};
const run = args[0] === "init" ? init({ ...common, as: flag("as") })
  : args[0] === "add" ? add(args[1], args[2], { ...common, repo: flag("repo") })
  : null;
if (!run) { console.error(`Unknown command: ${args[0]}\n\n${help}`); process.exit(2); }
run.catch((e) => { console.error(`clave: ${explain(e)}`); process.exit(1); });
