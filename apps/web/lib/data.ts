// Plan verisinin tek giriş noktası. Görünümler kaynağı bilmez.
//   DATA_MODE=mock (varsayılan): data/plan.mock.json — mock verinin tek kaynağı
//   DATA_MODE=live: ${API_URL}/plan.json — apps/api; oturumun token'ıyla (Authorization: Bearer)
// Ortam değişkenleri sunucu tarafında okunur; Flect [vars] ile deploy sonrası değiştirilebilir.
import { readFile } from "node:fs/promises";
import path from "node:path";

export type Plan = {
  generatedAt: string;
  commit: string;
  today: string;
  [key: string]: unknown;
};

export type DataMode = "mock" | "live";

export function dataMode(): DataMode {
  return process.env.DATA_MODE === "live" ? "live" : "mock";
}

/** orgRef: aktif org'un slug'ı (X-Org-Id); API onu PDP'den geçirip o org'un tenant'ını okur. */
export async function loadPlan(token: string | null, orgRef: string | null): Promise<Plan> {
  if (dataMode() === "live") {
    // Yerelde API_URL; Flect'te [[services]] API → API_SERVICE_URL (iç ağ).
    const api = process.env.API_SERVICE_URL ?? process.env.API_URL;
    if (!api) throw new Error("DATA_MODE=live needs API_URL");
    if (!token) throw new Error("No session token for the API");
    if (!orgRef) throw new Error("no active org");
    const r = await fetch(`${api.replace(/\/+$/, "")}/plan.json`, {
      cache: "no-store",
      headers: { authorization: `Bearer ${token}`, "x-org-id": orgRef },
    });
    if (!r.ok) throw new Error(`plan.json: HTTP ${r.status}`);
    return r.json();
  }
  // Dev'de cwd apps/web; standalone imajda server.js cwd'yi /app/apps/web yapar, data /app/data'dadır.
  const file = process.env.PLAN_MOCK_PATH ?? path.resolve(process.cwd(), "../../data/plan.mock.json");
  return JSON.parse(await readFile(file, "utf8"));
}
