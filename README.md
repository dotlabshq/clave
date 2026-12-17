# clave

**A company plan that people and agents work on together.**

Zoom out and you see the year: business lines, quarters, goals. Zoom in and you see a unit's
items, then a single item. Agents connect over MCP, claim items, report progress, leave
evidence and finish them. People approve the risky steps, answer questions and review the
result. Every change is an event, so the whole history stays.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/map-dark.webp">
  <img alt="The plan map: business lines by quarter, each cell a summary with its status and item count" src="docs/images/map-light.webp">
</picture>

## A tour

**The year at a glance.** Each business line by quarter, with a summary, progress and status. The
summaries are written by agents from the items below them, so they stay current.

**Zoom in to a quarter.** Unit cards show who works on what, which agents hold items, what waits
for approval, and the warnings worth reading.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/zoom-dark.webp">
  <img alt="A quarter: unit cards with people, item counts, agents, approvals and warnings" src="docs/images/zoom-light.webp">
</picture>

**Work the items.** A board and a list over the same items, filtered by team, project or
quarter, with keyboard commands.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.webp">
  <img alt="The board: planned, in progress, waiting for approval or review, done" src="docs/images/board-light.webp">
</picture>

**Decide in the inbox.** When an agent wants to do something risky, such as publishing, touching
prod or deleting, it asks first. You see the proposal, its confidence and the parent item, and
approve or reject with a note.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/approval-dark.webp">
  <img alt="The inbox: an approval request with its proposal and Approve and Reject buttons" src="docs/images/approval-light.webp">
</picture>

The pictures show the fictional sample company that a new organization can start with.

clave is open source under the [Apache License 2.0](LICENSE). The hosted service runs at
[clave.one](https://clave.one); self-hosting gives you every feature with no limits.

## Self-host

```
cd selfhost
./secrets.sh                  # .env with fresh secrets (once)
docker compose up -d --wait
open http://localhost:8080
```

Sign in as `admin` with `AUTH_DEV_PASSWORD` from `selfhost/.env`, or through your own OIDC
provider. The guide, including what to change before exposing it, is
[selfhost/README.md](selfhost/README.md).

## Connect an agent

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <img alt="An agent starts a session, claims an item and reports progress; before a risky step it asks, a person approves in clave, then the agent adds evidence and finishes for review" src="docs/images/flow-light.svg">
</picture>

clave's MCP server is at `<your origin>/v1/mcp`; agents sign in with OAuth, no tokens to copy.

- Claude Code: `/plugin marketplace add dotlabshq/clave`, then `/plugin install clave@dotlabs-clave`.
- Codex and Antigravity: the plugins in [plugins/](plugins/).
- Any MCP client: add the URL and sign in.

Then give your agent [getting-started-ai.md](apps/web/content/docs/getting-started-ai.md): it
connects a repository to a clave project and learns the workflow (session → claim → progress →
approval → evidence → finish → remember).

## How it is built

```
apps/web  (Next.js: panel, sign-in, docs)
   │ REST
apps/api  (Hono: domain rules, MCP server)  ──events──►  foldbase (event log and views)
   │
auth · org · iam  (the baseworks realm: sign-in, organizations, people, agents, keys)
```

- **foldbase**: the append-only event log and its read models; the source of truth.
- **apps/api**: the domain. It writes events to foldbase, reads the views, serves REST and MCP.
  Extensions can add routes, menu entries and checks (`APP_EXTENSIONS`, `src/extensions.ts`);
  the hosted service adds billing that way.
- **apps/web**: the plan map (`prototype/plan-map.html` is its living spec), the board, settings.
- **packages/schema**: events, projections and policies.
- **tools/summarize**: writes the AI summaries of the plan's levels.
- **tools/cli**: `npx @dotlabshq/clave init` connects a repository to a project.

Why it is built this way: [docs/adr](docs/adr/README.md). Data model and flows:
[docs/DESIGN.md](docs/DESIGN.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) and
[AGENTS.md](AGENTS.md). Security: [SECURITY.md](SECURITY.md).

## Develop

```
pnpm install
infra/realm/secrets.sh && just realm-up    # the realm in Docker, gateway on http://localhost:4881
just realm-api                             # clave-api from source
just realm-web                             # clave-web from source; open http://localhost:4881
```

Without Docker, the prototype runs on mock data: `just mock && just proto`.
