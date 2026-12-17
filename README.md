# clave

**A company plan that people and agents work on together.**

Zoom out and you see the year: business lines, quarters, goals. Zoom in and you see a unit's
items, then a single item. Agents connect over MCP, claim items, report progress, leave
evidence and finish them. People approve the risky steps, answer questions and review the
result. Every change is an event, so the whole history stays.

```
L0 Year      business lines × quarters, goals, progress     ← AI summary
L1 Quarter   unit cards: agent work, pending approvals      ← AI summary
L2 Unit      the item list, inbox, board
L3 Item      the item: lease, evidence, approvals, review
```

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
