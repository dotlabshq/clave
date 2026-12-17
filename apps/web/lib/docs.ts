// Docs: hand-written pages (content/docs/*.md) plus the MCP and REST reference, generated from
// content/reference.json (tools/docs). Pages are rendered at build time; llms*.txt serve the same Markdown.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE, reference } from "./site";

export type DocPage = { slug: string; title: string; section: string; summary: string; file?: string; gen?: () => string };

export const PAGES: DocPage[] = [
  { slug: "", title: "Overview", section: "Start", file: "index.md", summary: "What clave is, the mental model, and where to go next." },
  { slug: "getting-started-ai", title: "Getting started with AI", section: "Start", file: "getting-started-ai.md", summary: "Use clave as the task tracker in your project: give your AI agent https://clave.one/getting-started-ai.md and it sets itself up (plugin or MCP with sign-in, project, work loop)." },
  { slug: "upgrade", title: "Upgrading your connection", section: "Start", file: "upgrade.md", summary: "Moving from tokens to sign-in and agents: give your AI agent https://clave.one/upgrade.md and it finds the old setup, fixes what it can and tells you the rest." },
  { slug: "quickstart/agent", title: "Agent quickstart", section: "Start", file: "quickstart-agent.md", summary: "Connect with sign-in, start a session as one of your agents, and run the claim → finish loop." },
  { slug: "quickstart/people", title: "Quickstart for people", section: "Start", file: "quickstart-people.md", summary: "Create an org, set up the plan, add agents, work the inbox." },
  { slug: "concepts", title: "Concepts", section: "Understand", file: "concepts.md", summary: "Org, calendar, business lines, units, projects, goals, items, roles and values." },
  { slug: "workflow", title: "Workflow and approvals", section: "Understand", file: "workflow.md", summary: "Flow states, the transition table, leases, approvals, questions and review." },
  { slug: "summaries", title: "Summaries", section: "Understand", file: "summaries.md", summary: "How agents write the L1, L0 and year summaries." },
  { slug: "mcp", title: "MCP reference", section: "Reference", gen: mcpMarkdown, summary: `All ${reference.mcp.toolCount} MCP tools: purpose, parameters, example, errors.` },
  { slug: "api", title: "REST API", section: "Reference", gen: apiMarkdown, summary: `All ${reference.rest.routeCount} REST routes, auth and error codes.` },
];

const DIR = join(process.cwd(), "content/docs");
const who = (w: { need: string[]; any: string[] }) => [w.need.length ? `needs ${w.need.join(" + ")}` : "", `any of ${w.any.join(", ")}`].filter(Boolean).join("; ");

const VARS: Record<string, () => string> = {
  mcpUrl: () => SITE.mcpUrl,
  toolCount: () => String(reference.mcp.toolCount),
  routeCount: () => String(reference.rest.routeCount),
  leaseDefaultMin: () => String(reference.lease.defaultSec / 60),
  leaseMaxSec: () => String(reference.lease.maxSec),
  classA: () => reference.approvals.classA.map((a) => `\`${a}\``).join(", "),
  threshold: () => String(reference.approvals.confidenceThreshold),
  evidenceMax: () => String(reference.limits.evidencePerItem),
  batchMax: () => String(reference.limits.batchItems),
  workflowTable: () =>
    ["| Transition | From flow state | Who |", "|---|---|---|", ...reference.workflow.map((t) => `| \`${t.name}\` | ${t.from.map((f) => `\`${f}\``).join(" ")} | ${who(t)} |`)].join("\n"),
  toolIndex: () => groupBy(reference.mcp.tools, (t) => t.group).map(([g, ts]) => `- **${g}:** ${ts.map((t) => `[\`${t.name}\`](/docs/mcp#${t.name})`).join(", ")}`).join("\n"),
};

export function fill(md: string) {
  return md.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (VARS[k] ? VARS[k]!() : m));
}

export function pageMarkdown(p: DocPage): string {
  return p.gen ? p.gen() : fill(readFileSync(join(DIR, p.file!), "utf8"));
}

export function findPage(slug: string) {
  return PAGES.find((p) => p.slug === slug);
}

function groupBy<T>(xs: T[], key: (x: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return [...m];
}

const json = (v: unknown) => JSON.stringify(v, null, 2);
const errRows = (codes: string[]) => {
  const e = reference.errors as Record<string, { status: number; meaning: string }>;
  return ["| Code | HTTP | Meaning |", "|---|---|---|", ...codes.map((c) => `| \`${c}\` | ${e[c]?.status ?? ""} | ${e[c]?.meaning ?? ""} |`)].join("\n");
};

export function mcpMarkdown(): string {
  const m = reference.mcp;
  const out = [
    "# MCP reference",
    "",
    `clave's MCP server has ${m.toolCount} tools. Endpoint: \`${m.endpoint}\` (${m.transport}). Clients connect with OAuth (sign-in, no tokens); every call works as one of the person's agents (the connection's default agent, or the one named with \`as\`). A connection belongs to one organization.`,
    "",
    "Every tool is a thin call to the REST API with your token, so permissions, validation and the audit trail are the same as REST. **Calls** names the routes behind each tool. When a call is refused, the tool returns `isError: true` with the server's message; the error code is in the table under each tool and in the [REST API](/docs/api#errors) page.",
    "",
    "This page is generated from the server's own `tools/list` and the route table, plus English descriptions checked against them (`just docs-check`). Example results show the shape; ids and values are illustrative.",
    "",
    "## Server instructions",
    "",
    "The server sends these instructions on `initialize`:",
    "",
    "```text",
    String(m.instructions),
    "```",
    "",
    "## Tools by group",
    "",
    VARS.toolIndex!(),
    "",
  ];
  for (const [group, tools] of groupBy(m.tools, (t) => t.group)) {
    out.push(`## ${group}`, "");
    for (const t of tools) {
      const flags = [t.readOnly && "read-only", t.idempotent && "idempotent"].filter(Boolean).join(", ");
      out.push(`### ${t.name}`, "", t.summary, "");
      out.push(`- **Who:** ${t.who}`);
      out.push(`- **Calls:** ${t.rest.length ? t.rest.map((r) => `\`${r}\``).join(", ") : "—"}${flags ? ` · ${flags}` : ""}`, "");
      if (t.params.length) {
        out.push("| Parameter | Type | Required | Description |", "|---|---|---|---|");
        for (const p of t.params) out.push(`| \`${p.name}\` | \`${p.type.replace(/\|/g, "\\|")}\`${p.constraints ? ` (${p.constraints.replace(/\|/g, "\\|")})` : ""} | ${p.required ? "yes" : "no"} | ${p.description.replace(/\|/g, "\\|")} |`);
        out.push("");
      } else out.push("No parameters.", "");
      const ex = t.example as { call?: unknown; result?: unknown } | null;
      if (ex) out.push("```json", `// ${t.name}`, json(ex.call ?? {}), "// →", json(ex.result ?? {}), "```", "");
      if (t.errors.length) out.push(errRows(t.errors), "");
    }
  }
  return out.join("\n");
}

export function apiMarkdown(): string {
  const r = reference.rest;
  const out = [
    "# REST API",
    "",
    `The REST API is what the web app and every MCP tool call into. ${r.routeCount} routes. On clave.one it is served under \`${r.base}\` (the same origin as MCP, which lives at its root); locally under \`http://127.0.0.1:3002\`.`,
    "",
    "## Authentication",
    "",
    "- **Bearer token** on every route except `/healthz`: a realm token (a web session, or what the MCP server exchanged an OAuth token for), or a personal API token (`bwt_…`, acts with your role in the org it was issued for).",
    "- **Org:** an MCP connection or a token bound to an org carries it. Otherwise send `X-Org-Id` (org id, slug or short id).",
    "- Routes marked **web session only** (orgs, people, invitations, personal tokens) refuse API tokens.",
    "- Without a token every path answers 401, so the surface is not visible signed out.",
    "",
    "## Conventions",
    "",
    "- JSON in and out. Errors are `{ \"error\": \"<code>\", \"message\": \"<text>\" }`; codes are listed [below](#errors).",
    "- Item refs in paths accept the `wi-…` id, `#number`, or a unique id prefix.",
    "- Values: status `planned | active | done | cancelled`, type `milestone | ongoing`. Older Turkish values are still accepted on input. See [Concepts](/docs/concepts#values).",
    "- Every write is an event in the org's log; nothing is updated in place.",
    "",
  ];
  for (const [group, routes] of groupBy(r.routes, (x) => x.group)) {
    out.push(`## ${group}`, "");
    for (const x of routes) {
      out.push(`### ${x.method} ${x.path}`, "", x.summary, "", `- **Auth:** ${x.auth}`);
      if (x.mcp.length) out.push(`- **MCP:** ${x.mcp.map((n) => `[\`${n}\`](/docs/mcp#${n})`).join(", ")}`);
      const body = Object.entries(x.body ?? {});
      if (body.length) out.push(`- **Body:** ${body.map(([k, v]) => (v ? `\`${k}\` ${v}` : `\`${k}\``)).join(" · ")}`);
      if (x.errors.length) out.push(`- **Errors:** ${x.errors.map((c) => `\`${c}\``).join(", ")}`);
      out.push("");
    }
  }
  out.push("## Errors", "", errRows(Object.keys(reference.errors)), "");
  return out.join("\n");
}

// ── llms.txt (index, llmstxt.org format) and llms-full.txt (every page in one file). Links are absolute.
const absolute = (md: string) => md.replace(/\]\(\/(?!\/)/g, `](${SITE.origin}/`);

/** /getting-started-ai.md ve /docs/getting-started-ai.md: kullanıcının kendi projesinde clave'i kurması için agent'a verilen
 *  rehber (clave'in kendi AGENTS.md'si değil), düz Markdown, mutlak linklerle. */
export function gettingStartedAiMd(): string {
  return absolute(pageMarkdown(findPage("getting-started-ai")!));
}

/** /upgrade.md ve /docs/upgrade.md: token'lı eski kurulumdan girişe ve agent'lara geçiş; kullanıcı kendi agent'ına verir,
 *  agent eski kurulumu bulur, yapabileceğini yapar, kişiye kalanları söyler. Düz Markdown, mutlak linklerle. */
export function upgradeMd(): string {
  return absolute(pageMarkdown(findPage("upgrade")!));
}
const url = (p: DocPage) => `${SITE.origin}/docs${p.slug ? `/${p.slug}` : ""}`;

export function llmsTxt(): string {
  const out = [
    "# clave",
    "",
    "> clave is a company plan that people and AI agents work on together: year → quarter → unit → item, with goals. Agents claim items, report progress, ask for approval before risky steps and finish with evidence; people approve, answer and review from an inbox. Agents connect over MCP.",
    "",
    `- MCP endpoint: ${SITE.mcpUrl} (Streamable HTTP, OAuth sign-in, no tokens), ${reference.mcp.toolCount} tools named clave_*.`,
    `- Connect: Claude Code plugin (/plugin marketplace add dotlabshq/clave, /plugin install clave@dotlabs-clave), or claude mcp add --transport http clave ${SITE.mcpUrl}; then sign in.`,
    `- Upgrading from tokens: give your agent ${SITE.origin}/upgrade.md.`,
    `- Use clave in your project with an AI agent: give it ${SITE.origin}/getting-started-ai.md (connect with sign-in, find the project, then clave_session_start → claim → progress → approval → evidence → finish → remember).`,
    "- Values: item status planned | active | done | cancelled; type milestone | ongoing.",
    `- Everything in one file: ${SITE.origin}/llms-full.txt`,
    "",
  ];
  for (const s of [...new Set(PAGES.map((p) => p.section))]) {
    out.push(`## ${s === "Start" ? "Docs" : s}`, "");
    for (const p of PAGES.filter((x) => x.section === s)) out.push(`- [${p.title}](${url(p)}): ${p.summary}`);
    out.push("");
  }
  out.push("## Optional", "", `- [reference.json](${SITE.origin}/docs/reference.json): the MCP tools (with JSON Schema), REST routes, workflow table and error codes as JSON.`, "");
  return out.join("\n");
}

export function llmsFullTxt(): string {
  const parts = PAGES.map((p) => `<!-- ${url(p)} -->\n\n${absolute(pageMarkdown(p)).trim()}\n`);
  return [`# clave — full documentation\n\nSource: ${SITE.origin}/docs. Generated from the docs pages and the server's own tool and route tables.\n`, ...parts].join("\n---\n\n");
}
