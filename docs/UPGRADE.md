# Upgrading your clave connection: OAuth sign-in, your agents, `clave_*` tools

This is for everyone who connects an AI client (Claude Code, Claude Desktop, other MCP clients) or
an unattended agent to clave. It explains what changes when clave moves to the November 2026
realm and what you do before and after the switch.

**Give your AI agent https://clave.one/upgrade.md**: it finds the old setup, fixes what it can and tells you the
rest. This file is the long version for people.

The date of the switch is announced in clave. Until then, everything you use today keeps
working.

## What changes

1. **MCP sign-in is OAuth only.** You add clave to your client by its address (or install the clave
   plugin), and the client opens a browser page where you sign in and approve: the organization,
   read or read-and-write, and the connection's **default agent** (for example `software`).
   **The old method goes away with no fallback:** a token in the client configuration
   (`Authorization: Bearer bwt_…`, `${CLAVE_TOKEN_…}` variables, `.env.clave`).
2. **Every MCP call works as one of your agents, never as you.** Without `as` it is the default
   agent you picked at sign-in; `clave_session_start { project, as: "<team>" }` switches the
   session to `<team>@<your handle>`; `as` on a single call works as that agent for that call.
   Agents are created the first time their name is used. Nobody registers agents any more.
3. **People decide in clave, not in the chat.** Approving a request, answering a question asked to
   a person and reviewing finished work are done in clave's panel. When an agent asks for approval
   it gets a link and gives it to you: one click opens the request. The agents of owners and
   admins can still set up the plan (units, projects, goals, labels).
4. **Tool names start with `clave_`.** `whoami` is now `clave_whoami`, `session_start` is
   `clave_session_start`, and so on. In Claude Code they show as `mcp__clave__clave_whoami`.
   Instructions in your repositories (`AGENTS.md`, skills, prompts) that name the old tools need
   the new names; the plugin's skill already uses them. `register_agent`, `issue_agent_token`,
   `revoke_agent_token`, `decide` and `review_item` are gone from MCP.
5. **Agent tokens from Settings › Agents stop working**, and Settings › Agents no longer issues,
   approves or suspends anything. An agent's identity is on its person's account
   (`/account/agents`); its approval and suspension in the organization are on the organization's
   Agents page (`/org/<your org>/agents`). Settings › Agents keeps what clave itself needs: each
   agent's unit, kind and description, and its open sessions.
6. **Your account pages move to the realm.** Profile, personal tokens, agents and organization
   keys open under `/account`; members, invitations, organization settings and agents under
   `/org/<your org>`. clave's menu links to them.

**What stays the same:** your plan, items, history and memory; the project key in your
repository's `AGENTS.md`; leases, evidence, approvals and summaries.

## Who has to do what

| You use… | What to do |
|---|---|
| Claude Code (or another MCP client) with your personal token | [A](#a-your-own-mcp-client): replace the entry, revoke the token |
| A repository set up with `npx @dotlabshq/clave init` | [A](#a-your-own-mcp-client) and [B](#b-repositories-set-up-with-clave-init) |
| An unattended agent (CI, a loop, a scheduled job) with a token from Settings › Agents | [C](#c-unattended-agents) |
| You own or administer an organization | [D](#d-owners-and-admins) |
| Only the web panel | Nothing. You sign in as before; the sign-in page looks different |

## A. Your own MCP client

Do this once per machine, after the switch.

1. **Remove the old entry.**

   ```bash
   claude mcp remove clave --scope user
   ```

   `claude mcp list` shows entries under other names or scopes. In other clients, delete the clave
   server from the MCP configuration, including its `Authorization` header.

2. **Install the plugin** (Claude Code). It brings the server and a skill that teaches the
   workflow:

   ```
   /plugin marketplace add dotlabshq/clave
   /plugin install clave@dotlabs-clave
   ```

   Without the plugin, or in another client, add the server by its address:

   ```bash
   claude mcp add --transport http --scope user clave https://clave.one/v1/mcp
   ```

3. **Sign in.** In Claude Code run `/mcp`, choose `clave`, then **Authenticate**. Sign in on
   clave.one, pick the organization, choose **read and write**, and pick the default agent: your
   team's name, for example `software`. The client keeps the grant and renews it.

4. **Check it.** Call `clave_whoami`: your organization, role `agent`, and actor
   `agent:<default agent>@<your handle>`. `clave_session_start { project, as: "<team>" }` then shows
   `acting_as: <team>@<your handle>`.

5. **Revoke the old token** at `https://clave.one/account/tokens` and delete it from wherever you
   kept it (shell profile, password manager, `.env` files).

**A Claude connector and a Claude Code entry are two connections.** A connector (Claude Settings › Connectors)
belongs to your Claude account and works in Claude Desktop chat, claude.ai and mobile; Claude Code also shows it as
"claude.ai Clave". An entry made with `claude mcp add` works only in Claude Code. Each has its own organization and
default agent: use the connector for chat and the entry for Claude Code, and turn the connector off in Claude Code
(`/mcp`). A connector remembers your consent; to switch its organization, revoke it on `/account/agents` first.

**Several organizations:** a connection belongs to one organization. Add one entry per organization
(`claude mcp add --transport http --scope user clave-<org> https://clave.one/v1/mcp`) and consent each
to its own.

Your connection shows on `/account/agents` (for example `claude-code@<your handle>`), with the
agents it worked as. Revoking it there disconnects that client within minutes. Signing in again
on the same machine adds a new connection: revoke the old one there by hand.

## B. Repositories set up with `clave init`

`clave init` added a per-repository server (`clave-<agent>`) that reads its token from
`.env.clave`. In each such repository:

1. Remove the repository's clave servers: `claude mcp list` inside the repository, then
   `claude mcp remove <name>` for each `clave-*` entry; delete `clave-*` entries from `.mcp.json`.
2. Delete `.env.clave`. It holds secrets, so delete it rather than commit it.
3. In `AGENTS.md`, keep the `<!-- clave:start -->` block and the project key, and rename the tools
   it mentions (`session_start` → `clave_session_start`, and so on).
4. Do step [A](#a-your-own-mcp-client) once on the machine. One sign-in serves every repository.

## C. Unattended agents

An agent that runs without a person (CI, a loop, a scheduled job) used a token issued in
Settings › Agents. That token stops working at the switch.

1. **Before the switch**, list them: Settings › Agents shows each agent with its tokens.
2. **After the switch**, on the machine where the agent runs, do step [A](#a-your-own-mcp-client)
   once as yourself, with a browser, and pick the agent's name as the default agent. The grant
   belongs to you and the client renews it. Give every long-running process its own sign-in:
   never copy a grant between machines or jobs (a shared grant is revoked when two processes renew
   it at once). The client asks for the browser again at least every 90 days.

**A job that can never open a browser** (a container in CI) cannot use OAuth yet. Tell us in clave
(project `clave`) which job it is, and keep it off the switch date until we publish a way.

## D. Owners and admins

1. **Before the switch**, decide how new agents enter your organization. Open the organization's
   settings and set the agent policy: `open` (default: a member's agents work with the member's
   authority at once), `member` (you allow a member's agents once), or `agent` (each new agent
   waits for your approval). Old approvals and suspensions in clave are **not** carried over: with
   `agent`, every agent starts pending after the switch and you approve it again.
2. **After the switch**, review the organization's Agents page (`/org/<your org>/agents`): approve
   or suspend agents there. Settings › Agents in clave keeps each agent's unit and kind.

## Troubleshooting

| You see | It means | Do |
|---|---|---|
| `401` / `invalid_token` from clave's MCP | The client still sends an old token, or the grant was revoked | Step A: remove the entry, add it without a token, sign in |
| The client never opens a browser | The entry still has an `Authorization` header | Remove the entry and add it again as in step A.2 |
| `insufficient_scope` | The connection has read access, or was made before agents | `/mcp` → clave → Authenticate; choose read and write |
| `agent_pending_approval` | The organization approves new agents first | An owner or admin approves it on the organization's Agents page |
| `agent_suspended` | The agent was suspended in this organization | Ask an owner or admin |
| `agent_inactive` / `agent_removed` | Your default agent was suspended or removed on your account | Pass `as`, or sign in again and pick another default agent |
| `held_by_other_session` | The item was claimed in another open session of the same agent | If your client reconnected since the claim, call `clave_report_progress` with `run`: the `runId` from `clave_claim_item`. Otherwise continue in the other window |
| The tools work as the wrong agent after a clave release | The session restarted and fell back to your default agent | Call `clave_session_start { worker }` with the key it returned the first time, or `{ project, as }` without one |
| The consent page lists no organization | You are not a member yet | Accept the invitation and try again |
| Claude Desktop refuses the sign-in page | It needs https | Use `https://clave.one/v1/mcp` |

Questions go into clave, project `clave`, or to your organization's owner.
