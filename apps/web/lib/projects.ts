// Project settings (ADR-0013): API /projects/:key/settings (owner, admin, project lead yazar; üyeler okur) ve plan.json'daki
// project listesi (sub-project ağacı, etkin freeze).
import { orgApi } from "@/lib/setup";

export type ProjectRow = { id: string; name: string; sub: string; line: string | null; repo: string | null; parent?: string; freeze?: { reason: string; until: number | null }; load?: { used: number; capacity: number | null }; archived?: true };
type Refs = string[] | null;
export type SettingsView = {
  lead: string | null; reviewer: string | null; askTargets: Refs; handoffTargets: Refs;
  approvers: { classA: Refs; classB: Refs };
  freeze: { on: boolean; reason: string; until: number | null } | null;
  memory: { write: "members" | "agents" | "leads"; rulesNeedApproval: boolean } | null;
  /** Aynı anda yürüyen iş sayısı (ADR-0016); null: kapasite yok. Sub-project miras almaz. */
  capacity: number | null;
};
/** Etkin değer: miras ve varsayılan uygulanmış; boş alan yok. */
export type EffectiveView = Omit<SettingsView, "freeze" | "memory" | "askTargets" | "handoffTargets" | "approvers"> & {
  askTargets: string[]; handoffTargets: string[]; approvers: { classA: string[]; classB: string[] };
  freeze: NonNullable<SettingsView["freeze"]>; memory: NonNullable<SettingsView["memory"]>; frozen: boolean;
};
export type ProjectSettings = {
  key: string; parent: string | null; own: SettingsView; effective: EffectiveView;
  from: Record<string, "own" | "parent" | "default">; canEdit: boolean; subProjects: string[];
};

export async function loadProjects(): Promise<ProjectRow[]> {
  const r = await orgApi("GET", "/plan.json");
  if (!r?.ok) throw new Error(`plan: HTTP ${r?.status ?? "no session"}`);
  return ((await r.json()) as { projects?: ProjectRow[] }).projects ?? [];
}

/** null: project yok (404). */
export async function loadProjectSettings(key: string): Promise<ProjectSettings | null> {
  const r = await orgApi("GET", `/projects/${encodeURIComponent(key)}/settings`);
  if (r?.status === 404) return null;
  if (!r?.ok) throw new Error(`project settings: HTTP ${r?.status ?? "no session"}`);
  return r.json();
}

/** Project memory ve brief (ADR-0013 faz 3): sub-project parent'ınkini de görür. */
export type MemoryEntry = { id: string; kind: string; text: string; refs: string[]; status: string; by: string; recordedAt: number; verifiedAt: number; stale: boolean; inherited?: true; project: string };
export type ProjectMemory = { note: string; brief: { text: string; by: string; at: number; inheritedFrom?: string } | null; memories: MemoryEntry[]; canWrite: boolean; canManage: boolean };

export async function loadProjectMemory(key: string): Promise<ProjectMemory | null> {
  const r = await orgApi("GET", `/projects/${encodeURIComponent(key)}/memory`);
  if (!r?.ok) return null;
  return r.json();
}

/** Ağaç sırası: her top-level project'in ardından sub-project'leri (ADR-0012). */
export function projectTree<T extends { id: string; parent?: string }>(rows: T[]): T[] {
  const ids = new Set(rows.map((p) => p.id));
  return rows.filter((p) => !p.parent || !ids.has(p.parent)).flatMap((t) => [t, ...rows.filter((p) => p.parent === t.id)]);
}
