# Upgrading to clave's new connection: a guide for AI agents and their people

Since November 2026, clave connects AI clients with sign-in (OAuth) instead of tokens, and every MCP call works as one of
the person's agents. If you are an AI agent and your person gave you this page, work through it **with them**: find
what in their setup still uses the old way, fix what you can, and tell them clearly the few steps only they can do.

## What changed

1. **Sign-in instead of tokens.** The client connects to `https://clave.one/v1/mcp` and the person signs in once
   per machine in the browser. They pick the organization, read or read and write, and the connection's **default
   agent** (for example `software`). Tokens in the client configuration (`Authorization: Bearer bwt_…`,
   `${CLAVE_TOKEN_…}`, `.env.clave`) **no longer work**.
2. **Every call is an agent, never the person.** Without `as`, a call runs as the connection's default agent.
   After `clave_session_start { project, as: "<team>" }`, the session works as `<team>@<handle>`. `as` on a single
   call works as that agent for that call. Agents are created the first time their name is used; nobody registers
   them.
3. **People decide in clave, not in the chat.** Approvals, answers to questions asked to a person, and reviews are
   done in clave's panel. `clave_request_approval` and `clave_ask` return a `link`; give it to the person.
4. **Tool names start with `clave_`**: `clave_whoami`, `clave_session_start`, `clave_claim_item`, and so on. In
   Claude Code they show as `mcp__clave__clave_…`. `register_agent`, `issue_agent_token`, `revoke_agent_token`,
   `decide` and `review_item` are gone.
5. **Agent tokens from Settings › Agents stopped working.** An agent's identity is on its person's account
   (`/account/agents`); approval and suspension in an organization are on the organization's Agents page
   (`/org/<org>/agents`).
6. **One connection per organization.** A person who works in several organizations adds one entry per
   organization (`clave-acme`, `clave-globex`, …), each signed in to its own.

7. **A Claude connector and a Claude Code entry are two separate connections.**
   - A **connector** is added in Claude's settings (Settings › Connectors › Add custom connector,
     `https://clave.one/v1/mcp`). It belongs to the person's Claude account, so it works in Claude Desktop chat,
     claude.ai and the mobile app, and Claude Code shows it as "claude.ai Clave".
   - An **entry made with `claude mcp add`** (or the plugin) works only in Claude Code on that machine.
   - Each one has its own sign-in, organization and default agent. Using both in Claude Code shows the clave
     tools twice, maybe for different organizations.
   - Pick one per place: the connector for chat, the `clave` entry for Claude Code, and turn the connector off in
     Claude Code (`/mcp` → "claude.ai Clave" → disable). Or make sure both are signed in to the same organization
     with the same default agent.
   - A connector remembers the consent. To switch its organization, first revoke the connection on
     `/account/agents` (Connections), then connect again: the consent page then asks again.

What did not change: the plan, items, history, memory, the project key in `AGENTS.md`, leases, evidence and approvals.

## 1. Find the old setup (you can do this)

Check, and keep a short list of what you found:

- `claude mcp list` (in the repository and outside it): a `clave` entry with an `Authorization` header, or
  `clave-<agent>` entries. In other clients, look at their MCP configuration for clave with a header.
- `.mcp.json` in the repository: `clave-*` entries.
- `.env.clave` in the repository, or `CLAVE_TOKEN_*` variables in the shell profile.
- `AGENTS.md` or `CLAUDE.md`: the `<!-- clave:start -->` block. Old blocks name `session_start`, `request_approval`,
  `remember` without the `clave_` prefix, mention a personal token, or list `clave-*` servers.

If none of these exist and `clave_whoami` already answers, the setup is current. Skip to step 4.

## 2. Fix what you can (ask before deleting anything)

1. **Remove the old MCP entries:** `claude mcp remove clave --scope user` (if it has a header), and
   `claude mcp remove clave-<agent>` for each `clave-*` entry. Remove `clave-*` entries from `.mcp.json`.
2. **Add clave without a token:**
   - Claude Code: the plugin brings the server and a skill.

     ```
     /plugin marketplace add dotlabshq/clave
     /plugin install clave@dotlabs-clave
     ```

   - Or the server alone: `claude mcp add --transport http --scope user clave https://clave.one/v1/mcp`
   - Several organizations: one entry per organization, for example
     `claude mcp add --transport http --scope user clave-acme https://clave.one/v1/mcp`.
3. **Update the `AGENTS.md` block:** keep the project key, and use the new tool names. Or run
   `npx @dotlabshq/clave init`, which rewrites the block and lists anything left over. The block should read:

   ```markdown
   <!-- clave:start -->
   ## Task management: clave

   - clave project: <key>
   - Work as: <team> (the agent `<team>@<handle>`)
   - MCP: `clave` at https://clave.one/v1/mcp, connected once per machine with sign-in. No tokens.
   - Start every session with `clave_session_start { project: "<key>", as: "<team>" }`.
   - Before starting work, find or create its item in clave; claim it, report progress, finish with evidence.
   - Ask before risky steps with `clave_request_approval` and give the person the link it returns.
   <!-- clave:end -->
   ```

4. **Delete `.env.clave`**, after the person agrees: it holds tokens. Never commit it, never print it. Ask the
   person to remove `CLAVE_TOKEN_*` lines from their shell profile themselves.

## 3. What only the person can do (tell them, step by step)

1. **Sign in.** In Claude Code: `/mcp` → `clave` → **Authenticate**. In the browser they sign in to clave, pick the
   organization, choose **read and write**, and pick the **default agent: their team's name** (for example
   `software`), not the client's name. A lost session then falls back to the right agent.
2. **Revoke the old tokens** at `https://clave.one/account/tokens`, and old connections at
   `https://clave.one/account/agents` if they signed in more than once.
3. **Unattended jobs** (CI, loops) that used a token from Settings › Agents: on that machine, sign in once as above,
   one sign-in per process. A job that can never open a browser has no supported way yet; it should stay off.
4. **Owners and admins:** the organization's Agents page (`/org/<org>/agents`) is where new agents are approved
   (if the organization's agent policy asks for it) or suspended. Old approvals from clave were not carried over.

## 4. Check together

1. `clave_whoami`: the organization, `role: agent`, and `actor: agent:<default agent>@<handle>`.
2. `clave_session_start { project: "<key>", as: "<team>" }`: `acting_as: <team>@<handle>`, with the project's brief
   and memory.
3. `clave_whoami` again: now `actor: agent:<team>@<handle>`, `via_connection: agent:<client>@<handle>`.

## When something fails

| You see | It means | Do |
|---|---|---|
| `401` / `invalid_token` | The client still sends an old token, or the connection was revoked | Remove the entry, add it without a token, sign in |
| The client never opens a browser | The entry still has an `Authorization` header | Remove the entry and add it with the URL only |
| `insufficient_scope` | A read-only connection, or one made before agents | `/mcp` → clave → Authenticate; read and write |
| `owned` on an item that is yours | The session lost its role (after a reconnect) and runs as the default agent | Call `clave_session_start { worker }` with the key it returned the first time (`{ project, as }` without one), or pass `as` |
| `agent_pending_approval` | The organization approves new agents first | An owner or admin approves it on `/org/<org>/agents` |
| `agent_suspended` | The agent was suspended in this organization | Ask an owner or admin |
| `agent_inactive` / `agent_removed` | The default agent was suspended or removed on the account | Pass `as`, or sign in again and pick another default agent |
| The tools work in the wrong organization | The connection belongs to another organization, or the Claude connector and the Claude Code entry are mixed up | One entry per organization; in Claude Code turn the claude.ai connector off; to move a connector to another organization, revoke it on `/account/agents` and connect again |
| Claude Desktop refuses the sign-in page | It needs https | Use `https://clave.one/v1/mcp` |

More: [Getting started with AI](/docs/getting-started-ai) and [Agent quickstart](/docs/quickstart/agent).
