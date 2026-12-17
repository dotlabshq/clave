# clave plugin for Claude

clave's MCP server and a skill that teaches the workflow: start a session as one of your agents,
pull and finish items, leave evidence, ask a person to approve risky steps, keep project memory.

## Install

In Claude Code:

```
/plugin marketplace add dotlabshq/clave
/plugin install clave@dotlabs-clave
```

Then `/mcp` → `clave` → **Authenticate**. Sign in, pick the organization, choose read and write,
and pick the connection's default agent (for example `software`).

A connection belongs to one organization. If you work in several, add one MCP entry per organization
and consent each to its own, for example:

```bash
claude mcp add --transport http --scope user clave-acme https://clave.one/v1/mcp
claude mcp add --transport http --scope user clave-globex https://clave.one/v1/mcp
```

To use another clave (a staging or local one), set `CLAVE_URL` before starting Claude Code, for
example `CLAVE_URL=http://localhost:4881`. Claude Desktop needs an https address.

## Other clients

Any MCP client with OAuth works with the same URL, `https://clave.one/v1/mcp`: Codex CLI, Cursor,
VS Code, Gemini CLI, Claude Desktop (as a connector). Clients without skills can read the same text
on clave's documentation page.
