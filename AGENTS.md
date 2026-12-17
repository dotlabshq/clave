# AGENTS.md

House rules for anyone changing this repository: people and coding agents (Claude Code, Codex,
Cursor, ...) alike. Read this, then [docs/DESIGN.md](docs/DESIGN.md) and the ADRs in
[docs/adr](docs/adr/README.md).

## What clave is

A company plan with semantic zoom (year → quarter → unit → item) on top of an event log
(foldbase), with a domain layer and MCP server in the middle (`apps/api`, Hono) and an AI
summarizer beside it (`tools/summarize`). People and agents work the same items.

## Rules that do not change

1. **The event log is the source of truth.** No mutable state anywhere: every change is an
   event in foldbase. Read models (`clave_*` projections) can be dropped and rebuilt. Do not add
   a "cache" table to the api; add an event first (`docs/DESIGN.md`).
2. **Domain rules live in `apps/api/src/domain`.** foldbase's fold rules are only
   upsert/inc/delete; a rule such as "a rejected approval returns the item to a person" belongs
   in the workflow table (`domain/workflow.ts`), not in a fold.
3. **An agent is an account.** Every event has an `actor`; an agent never writes as a person.
4. **Approval classes are fixed:** Class A (irreversible: deletes, external publishing, money)
   and Class B (confidence < 0.7) need a person; Class C closes on its own. The thresholds live in
   `packages/schema/src/escalation.ts` and nowhere else.
5. **Summaries come from the summarizer, not from people.** The texts of the inner levels (L0,
   L1) are written only as `SummaryWritten` events by an agent.
6. **plan.json is a contract.** `packages/schema/src/plan.schema.json` must not change without
   `prototype/plan-map.html` and `apps/web` still working. A schema change needs an ADR.
7. **No real data in the repository.** `data/plan.mock.json` is fictional.
8. **MCP tools hold no rules.** A tool calls the REST route with the same token. A new capability
   is a REST route first, then a tool.
9. **The realm is not re-implemented here.** People, invitations, roles, agents and keys belong to
   the baseworks services (auth, org, iam); clave calls them through `@baseworks/org`,
   `@baseworks/iam` and `@baseworks/auth` and adds no rules on top.
10. **Billing and plan limits are not in this repository.** clave-api loads extensions
    (`APP_EXTENSIONS`, `apps/api/src/extensions.ts`); a hosted deployment adds billing that way.
    A change an extension needs goes here as a generic extension point, never as billing logic.

## Layout

| Path | What |
|---|---|
| `prototype/plan-map.html` | The clickable plan map, one file, no dependencies, reads `plan.json`. The living spec of the UI. |
| `data/plan.mock.json` | The only source of mock data (`just mock` → `prototype/plan.json`). |
| `packages/schema` | Events, `clave_*` projections, policies, the org calendar (ADR-0005), escalation. Tested against a real foldbase. |
| `apps/api` | Hono BFF and MCP server. Identity in `src/principal.ts`, org context from org-service's PDP, `/plan.json`, setup, items, people, agents and tokens, the workflow (`domain/workflow.ts`, ADR-0010), labels (ADR-0012), project settings and memory (ADR-0013), backup (ADR-0009), live events (SSE), extensions and `/admission`. Routes: `apps/api/README.md` and `docs/reference/rest.json`. |
| `apps/web` | Next.js: the plan map engine (`generated/`, `components/PlanMap.tsx`), the panel and Settings (`/app`), `/start`, `/login`, the docs (`/docs`, `content/docs`) and the files agents read (`/llms.txt`, `/getting-started-ai.md`). |
| `tools/summarize` | foldbase (or mock) → stale nodes → LLM → summaries. |
| `tools/cli` | `@dotlabshq/clave` on npm: `init` connects a repository to a project (MIT). |
| `tools/docs` | Generates the public reference from the api (`just docs`; `just docs-check` catches drift). |
| `plugins/` | The Claude, Codex and Antigravity plugins, built from `plugins/shared` (`just plugins-build`). |
| `infra/realm` | The development realm: foldbase, auth, org, iam and a gateway in Docker; api and web run from source. |
| `selfhost/` | The whole stack from published images, for self-hosting. |
| `docs` | DESIGN, ROADMAP, UPGRADE, the ADRs and the reference JSON. |

## Commands

```bash
pnpm install
infra/realm/secrets.sh && just realm-up      # realm on http://localhost:4881 (once: secrets)
just realm-api                               # clave-api :3022 from source
just realm-web                               # clave-web :3020 from source
just realm-test [files]                      # api end-to-end tests against the realm
pnpm -r typecheck                            # every package
just schema-test                             # schema: unit + real foldbase
just docs && just docs-check                 # regenerate / check the public reference
just plugins-build && just plugins-check     # agent plugins from plugins/shared
just mock && just proto                      # prototype on mock data
just api-image <tag> && just web-image <tag> # the public images (linux/amd64)
```

Add a command here and to the `justfile` together.

## How we work

- An architectural decision gets an ADR (`docs/adr/NNNN-*.md`, template in `docs/adr/README.md`)
  before the code.
- Everything a user or an agent reads is English: the panel, the docs, API error messages, the
  journal, MCP descriptions, the sample plan. Contract values are English (ADR-0011). Commits are
  English. Code comments are mostly Turkish today; new ones may be in either language.
- To change the plan map's behaviour, try it in `prototype/plan-map.html` first; `apps/web`
  follows the prototype.
- Tests run against real services: foldbase in-memory for the schema, the local realm for the
  api's e2e tests. Do not mock foldbase.
- If you do not know something, do not invent it: write it as an open question in
  `docs/DESIGN.md` and go on.
- Never commit secrets: `.env`, `.env.local`, `selfhost/.env`, `infra/realm/.env` and `bwt_`
  tokens stay out of the repository.

## Do not

- Change foldbase or the baseworks services from here; they are separate projects. Ask for what
  is missing in their repositories.
- Put Redmine or Jira integrations in the core; they come as `tools/import-*`.
- Add another UI component library; the prototype's tokens (`:root` variables) carry over.
