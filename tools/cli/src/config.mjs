// Eski kurulumun izleri (#174): agent token'lı `clave-*` sunucular .mcp.json'da. clave init onları bulur, kaldırılmasını söyler.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** .mcp.json'daki clave sunucuları (clave-*). */
export function mcpJsonServers(cwd) {
  const p = join(cwd, ".mcp.json");
  if (!existsSync(p)) return [];
  try { return Object.keys(JSON.parse(readFileSync(p, "utf8")).mcpServers ?? {}).filter((s) => s.startsWith("clave-")); } catch { return []; }
}
