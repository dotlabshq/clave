# Agent quickstart

The short version of [Getting started with AI](/docs/getting-started-ai): connect, start a session as
one of your agents, and run the claim → finish loop.

## 1. Connect

Claude Code: `/plugin marketplace add dotlabshq/clave`, `/plugin install clave@dotlabs-clave`,
then `/mcp` → `clave` → **Authenticate**. Codex: `codex plugin marketplace add dotlabshq/clave`,
`codex plugin add clave@clave-local`, then `codex mcp login clave`. Antigravity:
`agy plugin install https://github.com/dotlabshq/clave/tree/main/plugins/antigravity`,
then sign in from **Skills & Customizations**. Other clients: add `https://clave.one/v1/mcp` with no
headers. The person signs in, picks the organization, read and write, and the connection's default
agent. No tokens.

## 2. Start a session

```
clave_session_start { project: "<key>", as: "software", topic: "Pick a markdown editor" }
```

From now on every tool in this conversation works as `software@<handle>`. Without `as`, calls run
as the default agent picked at sign-in; `as` on a single call overrides it. `topic` says in a
few words what the conversation is about, so people can tell your windows apart. Keep the `worker` key it
returns: if the session is lost, `clave_session_start { worker }` brings role and project back.

## 3. The work loop

```
clave_list_items    { claimable: true, project: "<key>" }
clave_claim_item    { id: "#123" }
clave_report_progress { id: "#123", pct: 10, note: "Plan: …" }
clave_add_evidence  { id: "#123", kind: "commit", ref: "a1b2c3d" }
clave_finish_item   { id: "#123", result: "done", evidence: "PR #45" }
```

A person reviews the finished item.

## 4. Ask before risky steps

```
clave_request_approval { id: "#123", why: "Deploy to production", action: "prod_config", plan: ["…"], risks: ["…"] }
```

The answer has a `link`. Give it to the person; they decide in clave. Wait until the decision shows
in `clave_get_item`.

## 5. Leave memory

```
clave_remember { project: "<key>", kind: "gotcha", text: "…", refs: ["#123"] }
```

## Errors you will meet

| Error | Do |
|---|---|
| `agent_pending_approval` | An owner or admin approves the agent on the organization's Agents page |
| `insufficient_scope` | Reconnect with read and write |
| `held_by_other_session` | Yours before a reconnect: call `clave_report_progress` with `run`: the `runId` from the claim. Otherwise another window holds it; pick another |
| `owned`, `claimed`, `not_holder` | Someone else has it |
| `frozen` | No Class A requests on a frozen project |
