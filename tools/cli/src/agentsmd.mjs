// AGENTS.md / CLAUDE.md'ye clave bloğu: her oturum aynı başlasın. Varsa blok yenilenir.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const START = "<!-- clave:start -->", END = "<!-- clave:end -->";

/** Blok (#174): proje, kimin agent'ı olarak, bağlanma (OAuth, token yok) ve oturum kuralları; araç adları `clave_*`. */
export function block({ project, site, as = "" }) {
  return `${START}
## Task management: clave

- clave project: ${project}${as ? `\n- Work as: ${as} (your agent \`${as}@<your handle>\`, created the first time it is used)` : ""}
- MCP: \`clave\` at ${site}/v1/mcp, connected once per machine with sign-in (Claude Code: the clave plugin; then /mcp → clave → Authenticate). No tokens. Guide: ${site}/getting-started-ai.md
- Start every session with \`clave_session_start { project: "${project}"${as ? `, as: "${as}"` : ""} }\`: read the brief, the rules (binding) and the gotchas. If the tool takes \`topic\`, say in a few words what the conversation is about. Keep the \`worker\` key it returns; if the session is lost, call it again with that key.
- Before starting work, find or create its item in clave; claim it, report progress, finish with evidence.
- Ask before risky steps with \`clave_request_approval\` (production, deletes, external publishing) and give the person the link it returns. Leave what the next session needs with \`clave_remember\`.
${END}
`;
}

/** Blok yeni biçimde mi (`clave_session_start`, token'sız). */
export function isCurrent(path) {
  if (!existsSync(path)) return false;
  const s = readFileSync(path, "utf8"), i = s.indexOf(START), j = s.indexOf(END);
  return i >= 0 && j > i && s.slice(i, j).includes("clave_session_start") && !/personal token|clave-[a-z0-9-]+`/.test(s.slice(i, j));
}

/** Hangi dosya: CLAUDE.md varsa o, yoksa AGENTS.md (yoksa oluşturulur). */
export function targetFile(cwd) {
  for (const f of ["AGENTS.md", "CLAUDE.md"]) if (existsSync(join(cwd, f))) return join(cwd, f);
  return join(cwd, "AGENTS.md");
}

/** Dosyadaki clave bloğu: proje anahtarı ve sunucu adları; blok yoksa null. `clave init` buradan "zaten kurulu" der. */
export function readBlock(path) {
  if (!existsSync(path)) return null;
  const s = readFileSync(path, "utf8");
  const i = s.indexOf(START), j = s.indexOf(END);
  if (i < 0 || j < i) return null;
  const b = s.slice(i, j);
  const project = b.match(/clave project: (\S+)/)?.[1] ?? "";
  const as = b.match(/Work as: (\S+)/)?.[1] ?? "";
  const servers = [...b.matchAll(/`(clave-[a-z0-9-]+)`/g)].map((m) => m[1]);
  return { project, as, servers };
}

export function upsert(path, text) {
  const old = existsSync(path) ? readFileSync(path, "utf8") : "";
  const i = old.indexOf(START), j = old.indexOf(END);
  const next = i >= 0 && j > i ? old.slice(0, i) + text.trimEnd() + old.slice(j + END.length) : `${old}${old && !old.endsWith("\n\n") ? (old.endsWith("\n") ? "\n" : "\n\n") : ""}${text}`;
  writeFileSync(path, next);
  return old ? "updated" : "created";
}
