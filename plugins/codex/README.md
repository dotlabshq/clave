# Clave for Codex

Use Clave's project plan and work-item tools in Codex. The plugin bundles the
`clave` skill and connects to `https://clave.one/v1/mcp` over Streamable HTTP
with browser OAuth.

## Install

Open this repository in Codex, then install **Clave** from the **Clave**
marketplace in the plugin picker. If the catalog is missing, restart the app
and reopen the repository.

To install via the Codex CLI, run these commands from the repository root.

```sh
codex plugin marketplace add .
codex plugin add clave@clave-local
```

## Sign in

Connect the bundled **clave** MCP server from the plugin in Codex. For the
CLI, run the following command after installation.

```sh
codex mcp login clave
```

In the browser, sign in to Clave, choose your organization and default agent,
and grant the access you need. Use read access to inspect the plan, or grant
write access if you want the agent to claim and update items. Then open a new
Codex chat and ask it to summarize open Clave work for the repository.

If you already have a working manual `[mcp_servers.clave]` entry, you can keep
it enabled and use it with the plugin's skill. To switch to the bundled server,
back up your Codex configuration and remove the manual `[mcp_servers.clave]`
block and any of its subtables. Setting `enabled = false` on that entry also
disables the bundled server because both use the same name.

Run `codex mcp get clave --json` and confirm that `enabled` is `true` and the
URL is `https://clave.one/v1/mcp`. Restart the chat and sign in if prompted.
To roll back, restore the manual block from your backup and restart the chat.
If a differently named manual entry points to the same endpoint, you can
disable that entry to avoid duplicate tools.
