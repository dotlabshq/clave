// Agent'lar ve API token'ları: API /agents (plandaki profiller ve oturumlar) ve /me/tokens (kişisel, iam `cli`).
// Token'ın secret'ı yalnız oluşturma yanıtında gelir; burada hiçbir yerde saklanmaz.
import { orgApi } from "@/lib/setup";

export type Token = { id: string; name: string; key_prefix: string; created_at: number; last_used_at: number | null; expires_at: number | null };
/** id = name@handle (sahipli) ya da yalnız name (eski kayıt); owner kişinin referansı. */
export type AgentSession = { id: string; person: string; agent: string; project: string | null; client: string; credential: string | null; started_at: number; live: boolean; last_seen: number | null };
/** #174: plandaki profil; onay ve askı org'un Agents sekmesinde (org-service), bağlantılar kişinin iam Agents sayfasında. */
export type AgentRow = { id: string; name: string; handle: string; owner: string | null; unit: string; kind: string; description: string; capacity?: number | null; sessions: AgentSession[] };

export const KIND: Record<string, string> = { worker: "worker", unit: "unit", research: "research", periodic: "periodic" };

/** manage: sahip/yönetici (herkesinkini görür); üye yalnız kendi agent'larını alır. */
export async function loadAgents(): Promise<{ agents: AgentRow[]; manage: boolean }> {
  const r = await orgApi("GET", "/agents");
  if (!r?.ok) throw new Error(`agents: HTTP ${r?.status ?? "no session"}`);
  return r.json();
}

export async function loadMyTokens(): Promise<Token[]> {
  const r = await orgApi("GET", "/me/tokens");
  if (!r?.ok) throw new Error(`tokens: HTTP ${r?.status ?? "no session"}`);
  return ((await r.json()) as { tokens: Token[] }).tokens;
}

export const when = (ms: number | null) =>
  ms ? new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never";
