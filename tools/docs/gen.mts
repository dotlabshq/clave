// Docs reference generator: clave's public docs (apps/web /docs, llms*.txt) read one file,
// apps/web/content/reference.json, and this script builds it from the code, not by hand.
//
//   MCP tools   ← the tools clave gives @baseworks/mcp (names, JSON Schema from zod, read/write) and its instructions
//   REST routes ← createApp().routes (method + path, every mounted route)
//   MCP → REST  ← the call('METHOD', path) inside each registerTool in apps/api/src/mcp.ts
//   workflow    ← domain/workflow.ts TABLE; approvals ← schema escalation.ts; lease ← domain/claim.ts
//
// The English text lives in docs/reference/{mcp,rest,errors}.json. The script fails when code and
// text drift apart: a tool, param or route without text, text for something that no longer exists,
// or an error code the API never returns. apps/api is only imported, never changed.
//
//   just docs        write apps/web/content/reference.json
//   just docs-check  fail if it is out of date (or any of the above)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from '../../apps/api/src/index'
import { INSTRUCTIONS, toolsForDocs } from '../../apps/api/src/mcp'
import { TABLE } from '../../apps/api/src/domain/workflow'
import { LEASE } from '../../apps/api/src/domain/claim'
import { CLASS_A_ACTIONS, CONFIDENCE_THRESHOLD } from '../../packages/schema/src/escalation'
import { EVIDENCE_MAX } from '../../packages/schema/src/events'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const API = join(ROOT, 'apps/api/src')
const OUT = join(ROOT, 'apps/web/content/reference.json')
const read = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'))

type Overlay = Record<string, { group: string; summary: string; who?: string; auth?: string; params?: Record<string, string>; body?: Record<string, string>; example?: unknown; errors?: string[] }>
const mcpText: Overlay = read('docs/reference/mcp.json')
const restText: Overlay = read('docs/reference/rest.json')
const errorText: Record<string, { status: number; meaning: string }> = read('docs/reference/errors.json')
const problems: string[] = []

// ── MCP: the tool definitions (@baseworks/mcp lists them the same way: zod → JSON Schema, read tools for read grants).
const init = { serverInfo: { name: 'clave', version: '0.2.0' }, instructions: INSTRUCTIONS }
const tools = toolsForDocs().map((t) => ({
  name: t.name, title: t.title, description: t.description,
  inputSchema: t.inputSchema,
  annotations: { readOnlyHint: t.access === 'read' } as Record<string, boolean>,
}))

// ── REST: every route the app mounts; ALL entries are middleware (and the MCP endpoint, documented apart).
const app = createApp((() => { throw new Error('docs: no storage') }) as never, { orgServiceUrl: 'http://docs.invalid' })
const routes = [...new Set(app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`))]

// ── MCP → REST: the routes each tool calls (call(...) in its block; plan() reads /plan.json).
// Template params match any route segment; archivePath(a) stands for /setup/{units,lines,projects,goals[/:fy]}/:key.
const mcpSource = readFileSync(join(API, 'mcp.ts'), 'utf8')
const pattern = (p: string) => new RegExp(`^${p.replace(/:\w+/g, '[^/]+').replace('{setup}', '(?:units|lines|projects|goals(?:/[^/]+)?)')}$`)
const backing: Record<string, string[]> = {}
for (const block of mcpSource.split(/server\.registerTool\(/).slice(1)) {
  const name = /^'(\w+)'/.exec(block)?.[1]
  if (!name) continue
  const used = new Set<string>()
  if (/\bplan\(\)|find\(await plan/.test(block)) used.add('GET /plan.json')
  for (const m of block.matchAll(/call(?:<[^>]*>)?\('(\w+)', [`'](.+?)(?:\$\{qs|[`'])/g)) {
    const path = m[2]!.replace(/\$\{encodeURIComponent\((?:\w+\.)?(\w+)!?\)\}/g, ':$1').replace('${archivePath(a)}', '/setup/{setup}/:key')
    const re = pattern(path), hits = routes.filter((r) => r.startsWith(`${m[1]} `) && re.test(r.slice(m[1]!.length + 1)))
    if (!hits.length) problems.push(`mcp.ts ${name}: ${m[1]} ${path} matches no route`)
    for (const h of hits) used.add(h)
  }
  backing[`clave_${name}`] = [...used]
}

// ── Error codes the API can actually return (literals in Invalid/Denied/OrgError/c.json({ error })).
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.ts') && !/\.test\.ts$|^\.|testing/.test(e.name) ? [join(dir, e.name)] : [])
const corpus = sources(API).map((f) => readFileSync(f, 'utf8')).join('\n')
// Also: `to ? 'archived' : 'not_archived'`, the org-service codes people.ts translates (MESSAGE keys), and
// `'invalid_' + field` (setup.ts, summaries.ts), which is real when the field name appears as a literal.
const codes = new Set([...corpus.matchAll(/(?:Invalid|Denied)\((?:\w+ \? )?'([a-z_]+)'(?: : '([a-z_]+)')?|OrgError\(\d+, '([a-z_]+)'|error: '([a-z_]+)'|code: '([a-z_]+)'/g)]
  .flatMap((m) => [m[1], m[2], m[3], m[4], m[5]].filter((x): x is string => !!x)))
// org-service's agent refusals that clave passes on (index.ts AGENT_REFUSAL keys, #174).
for (const m of /const AGENT_REFUSAL[^{]*\{([^}]*)\}/.exec(corpus)?.[1]?.matchAll(/^\s*([a-z_]+):/gm) ?? []) codes.add(m[1]!)
const peopleSource = readFileSync(join(API, 'people.ts'), 'utf8')
for (const m of /const MESSAGE[^{]*\{([^}]*)\}/.exec(peopleSource)?.[1]?.matchAll(/^\s*([a-z_]+):/gm) ?? []) codes.add(m[1]!)
const dynamicInvalid = /'invalid_' \+ field/.test(corpus)
const known = (code: string) => codes.has(code) || (dynamicInvalid && code.startsWith('invalid_') && corpus.includes(`'${code.slice(8)}'`))
for (const code of Object.keys(errorText)) if (!known(code)) problems.push(`errors.json: "${code}" never appears in apps/api/src`)
const checkErrors = (where: string, list: string[] = []) => { for (const e of list) if (!errorText[e]) problems.push(`${where}: error "${e}" is not in errors.json`) }

// ── Join code and text; collect drift.
const toolNames = new Set(tools.map((t) => t.name))
for (const k of Object.keys(mcpText)) if (!toolNames.has(k)) problems.push(`mcp.json: "${k}" is not an MCP tool any more`)
const mcp = tools.map((t) => {
  const o = mcpText[t.name]
  if (!o) { problems.push(`mcp.json: no text for tool "${t.name}"`); return null }
  const props = t.inputSchema.properties ?? {}
  for (const p of Object.keys(props)) if (!o.params?.[p]) problems.push(`mcp.json: ${t.name}.${p} has no description`)
  for (const p of Object.keys(o.params ?? {})) if (!props[p]) problems.push(`mcp.json: ${t.name}.${p} is not a parameter any more`)
  checkErrors(`mcp.json ${t.name}`, o.errors)
  const required = new Set(t.inputSchema.required ?? [])
  return {
    name: t.name, group: o.group, summary: o.summary, who: o.who ?? '', readOnly: !!t.annotations?.readOnlyHint, idempotent: !!t.annotations?.idempotentHint,
    rest: backing[t.name] ?? [],
    params: Object.entries(props).map(([name, s]) => ({ name, required: required.has(name), type: typeOf(s), constraints: constraintsOf(s), description: o.params![name]! })),
    inputSchema: t.inputSchema, example: o.example ?? null, errors: o.errors ?? [],
    source: { title: t.title ?? '', description: t.description ?? '' },
  }
}).filter(Boolean)

for (const k of Object.keys(restText)) if (!routes.includes(k)) problems.push(`rest.json: "${k}" is not a route any more`)
const rest = routes.map((r) => {
  const o = restText[r]
  if (!o) { problems.push(`rest.json: no text for route "${r}"`); return null }
  checkErrors(`rest.json ${r}`, o.errors)
  const [method, path] = r.split(' ')
  return { method, path, group: o.group, summary: o.summary, auth: o.auth ?? '', body: o.body ?? null, errors: o.errors ?? [], mcp: Object.keys(backing).filter((n) => backing[n]!.includes(r)) }
}).filter(Boolean)

function typeOf(s: Record<string, unknown>): string {
  if (Array.isArray(s.enum)) return (s.enum as string[]).map((v) => JSON.stringify(v)).join(' | ')
  if (s.type === 'array') return `${typeOf((s.items ?? {}) as Record<string, unknown>)}[]`
  return String(s.type ?? (s.$ref ? 'string[]' : 'object'))
}
function constraintsOf(s: Record<string, unknown>): string {
  const c: string[] = []
  if (s.minLength !== undefined || s.maxLength !== undefined) c.push(`${s.minLength ?? 0}–${s.maxLength ?? '∞'} chars`)
  if (s.minimum !== undefined || s.maximum !== undefined) c.push(`${s.minimum ?? '−∞'}–${s.maximum ?? '∞'}`)
  if (s.minItems !== undefined || s.maxItems !== undefined) c.push(`${s.minItems ?? 0}–${s.maxItems ?? '∞'} items`)
  if (s.pattern) c.push(`pattern ${s.pattern}`)
  return c.join(', ')
}

const reference = {
  note: 'Generated by tools/docs/gen.ts from apps/api. Do not edit; change the code or docs/reference/*.json and run `just docs`.',
  mcp: { endpoint: 'https://clave.one/v1/mcp', transport: 'Streamable HTTP with sessions (MCP-Session-Id), OAuth 2.1 (RFC 9728 metadata), JSON responses', server: init.serverInfo, instructions: init.instructions, toolCount: mcp.length, tools: mcp },
  rest: { base: 'https://clave.one/v1/mcp', routeCount: rest.length, routes: rest },
  workflow: Object.entries(TABLE).map(([name, r]) => ({ name, from: r.from, need: r.need ?? [], any: r.any })),
  approvals: { classA: [...CLASS_A_ACTIONS], confidenceThreshold: CONFIDENCE_THRESHOLD },
  lease: LEASE,
  limits: { evidencePerItem: EVIDENCE_MAX, batchItems: Number(/BATCH_MAX = (\d+)/.exec(readFileSync(join(API, 'items.ts'), 'utf8'))?.[1]) },
  errors: errorText,
}

const json = `${JSON.stringify(reference, null, 2)}\n`
if (problems.length) { console.error(`docs: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`); process.exit(1) }
if (process.argv.includes('--check')) {
  let cur = ''
  try { cur = readFileSync(OUT, 'utf8') } catch { /* missing */ }
  if (cur !== json) { console.error('docs: apps/web/content/reference.json is out of date; run `just docs`'); process.exit(1) }
  console.log(`docs: up to date (${mcp.length} tools, ${rest.length} routes)`)
} else {
  writeFileSync(OUT, json)
  console.log(`docs: wrote ${OUT.slice(ROOT.length)} (${mcp.length} tools, ${rest.length} routes)`)
}
process.exit(0)
