# @dotlabshq/clave

Connect a repository to [clave](https://clave.one) in one command:

```bash
npx @dotlabshq/clave init
```

It signs you in through the browser, picks the org and the project (matched from this folder's git
remote, or created if you are an owner or admin), asks which of your agents works here (your team,
for example `software`), and writes the clave block to `AGENTS.md` (or `CLAUDE.md`). Every session in
the repository then starts with `clave_session_start { project, as }` and works as your agent
`<as>@<your handle>`.

**No tokens.** init issues none and writes no MCP configuration into the repository. Your AI client
connects to clave once per machine with sign-in (OAuth):

- Claude Code: `/plugin marketplace add dotlabshq/clave`, then `/plugin install clave@dotlabs-clave`;
- Codex: `codex plugin marketplace add dotlabshq/clave`, then `codex plugin add clave@clave-local`;
- Antigravity: `agy plugin install https://github.com/dotlabshq/clave/tree/main/plugins/antigravity`;
- any MCP client: `claude mcp add --transport http --scope user clave https://clave.one/v1/mcp` (or
  the URL in its own configuration, with no headers);

then authenticate (Claude Code: `/mcp` → `clave` → **Authenticate**; Codex: `codex mcp login clave`;
Antigravity: **Skills & Customizations**): sign in, pick the org, read and write, and the default
agent.

## Upgrading from 0.3 and earlier

Older versions registered agents, issued agent tokens, wrote `clave-<agent>` MCP servers and kept the
tokens in `.env.clave`. Those tokens stop working when clave moves to OAuth. Run `init` again in such a
repository: it rewrites the block to the new form, keeps the project, and lists what to remove
(`claude mcp remove clave-<agent>`, the entries in `.mcp.json`, `.env.clave`). See
[clave.one/docs/upgrade](https://clave.one/docs/upgrade) (or give your agent https://clave.one/upgrade.md).

## Adding to an existing setup

```bash
npx @dotlabshq/clave add unit "Platform"      # owner or admin
npx @dotlabshq/clave add project "Web"        # owner or admin; repo = this folder's git remote
```

Agents are not added: an agent comes into being the first time a session names it
(`clave_session_start { as }`). Owners and admins approve or suspend agents on the organization's
Agents page; Settings › Agents in clave gives each agent its unit and kind.

## Options

| Option | |
|---|---|
| `--org <slug>` | Org to use (default: ask) |
| `--project <key>` | Existing project key (default: match this repository) |
| `--as <name>` | The team or agent name you work as (default: ask) |
| `--repo <remote>` | `add project`: repository instead of this folder's remote |
| `--yes` | Accept the defaults without asking |
| `--no-open` | Don't open the browser; print the sign-in link only |
| `--url <site>` | clave site (default: `https://clave.one`, or `CLAVE_URL`) |
