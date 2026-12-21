// Plan kurulumu: API /setup (yalnız owner/admin); orgApi diğer komutlar için de (/items). Aktif org X-Org-Id olarak gider; yetkiyi API PDP'den sorar.
import { activeOrg } from "@/lib/orgs";
import { getAccessToken } from "@/lib/session";

export type Setup = {
  years: Array<{ fy: string; periods: Array<{ key: string; label: string; start: string; end: string }> }>;
  units: Array<{ key: string; name: string; lead: string; members: string[]; archived: boolean }>;
  lines: Array<{ key: string; name: string; sub: string; order: number; archived: boolean }>;
  projects: Array<{ key: string; name: string; sub: string; line: string | null; repo: string | null; parent: string | null; archived: boolean }>;
  goals: Array<{ key: string; fy: string; line: string; title: string; unit: string; description: string; target: string; measure: { unit: string; start: number; target: number } | null; archived: boolean }>;
};

/** Açık iş sayıları (planlandı, devam): arşiv engelini Ayarlar'da önceden göstermek için (ADR-0008). */
export type OpenCounts = {
  unit: Record<string, number>; project: Record<string, number>; goal: Record<string, number>;
  /** Hedefin son ölçümü ve ilerlemesi (ADR-0016), `fy/key` ile; aynı plan.json okumasından. */
  measured: Record<string, { value?: number; at?: string; progress: number }>;
};

export async function loadOpenCounts(): Promise<OpenCounts> {
  const out: OpenCounts = { unit: {}, project: {}, goal: {}, measured: {} };
  const r = await orgApi("GET", "/plan.json");
  if (!r?.ok) return out;
  const plan = (await r.json()) as {
    items?: Array<{ unit: string; project?: string; goal: string; year: string; status: string }>;
    years?: Record<string, { goals?: Array<{ id: string; progress: number; measure?: { value?: number; at?: string } }> }>;
  };
  for (const [fy, y] of Object.entries(plan.years ?? {})) {
    for (const g of y.goals ?? []) if (g.measure) out.measured[`${fy}/${g.id}`] = { value: g.measure.value, at: g.measure.at, progress: g.progress };
  }
  const inc = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };
  for (const i of plan.items ?? []) {
    if (i.status !== "planned" && i.status !== "active") continue;
    inc(out.unit, i.unit);
    if (i.project) inc(out.project, i.project);
    if (i.goal) inc(out.goal, `${i.year}/${i.goal}`);
  }
  return out;
}

export const canEdit = (role: string | undefined) => role === "owner" || role === "admin";

const apiBase = () => (process.env.API_SERVICE_URL ?? process.env.API_URL ?? "").replace(/\/+$/, "");

/** API'ye aktif org adına istek (`path` API köküne göre). Token ya da org yoksa null. `signal`: akış (SSE) için. */
export async function orgApi(method: string, path: string, body?: unknown, init: { signal?: AbortSignal } = {}): Promise<Response | null> {
  const [token, org] = await Promise.all([getAccessToken(), activeOrg()]);
  if (!token || !org) return null;
  return fetch(`${apiBase()}${path}`, {
    method,
    cache: "no-store",
    ...(init.signal ? { signal: init.signal } : {}),
    headers: { authorization: `Bearer ${token}`, "x-org-id": org.slug, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export const setupApi = (method: string, path: string, body?: unknown) => orgApi(method, `/setup${path}`, body);

/** Scoped label registry (ADR-0012): /labels, kurulumun dışında (agent da tanımlar). */
export type LabelRec = { key: string; color: string; description: string; archived: boolean };
export async function loadLabels(): Promise<LabelRec[]> {
  const r = await orgApi("GET", "/labels");
  if (!r?.ok) throw new Error(`labels: HTTP ${r?.status ?? "no session"}`);
  return r.json();
}

/** Başlangıç label seti (#144): tek kaynak API'de (@clave/schema DEFAULT_LABELS); sayfa listeyi buradan gösterir. */
export type DefaultLabels = { labels: Array<{ key: string; color: string; description: string }>; area: Array<{ key: string; color: string; description: string }> };
export async function loadDefaultLabels(): Promise<DefaultLabels> {
  const r = await orgApi("GET", "/labels/defaults");
  return r?.ok ? r.json() : { labels: [], area: [] };
}

export async function loadSetup(): Promise<Setup> {
  const r = await setupApi("GET", "");
  if (!r?.ok) throw new Error(`setup: HTTP ${r?.status ?? "no session"}`);
  return r.json();
}
