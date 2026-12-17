# tools/docs — reference generator

Builds `apps/web/content/reference.json`, the one file the public docs (`/docs`, `/llms.txt`,
`/llms-full.txt`) read for the MCP and REST reference. Nothing in it is typed by hand:

| From the code | How |
|---|---|
| MCP tools, parameters, JSON Schema, annotations, server instructions | `initialize` + `tools/list` against `mcpHandler` (`apps/api/src/mcp.ts`) |
| REST routes | `createApp().routes` (`apps/api/src/index.ts`) |
| Which route each tool calls | the `call(...)` / `plan()` in each `registerTool` block |
| Workflow transitions | `TABLE` in `apps/api/src/domain/workflow.ts` |
| Approval classes, lease, limits | `packages/schema/src/escalation.ts`, `domain/claim.ts`, `EVIDENCE_MAX` |

The English text is in `docs/reference/`: `mcp.json` (per tool), `rest.json` (per route),
`errors.json` (per error code). The generator fails when they drift from the code: a tool,
parameter or route without text, text for one that is gone, or an error code the API never returns.

```bash
just docs         # write reference.json
just docs-check   # fail if it is out of date
```

It runs with apps/api's `tsx` and only imports apps/api; it never changes it.
After an API or MCP change: `just docs`, fill in what it reports, commit `reference.json` with the change.
