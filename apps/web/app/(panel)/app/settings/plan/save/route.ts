// Kurulum formlarının POST'u: `op` alanı API komutunu seçer, sonra kurulum sayfasına döner (303).
// Hata mesajı API'den gelir ve sayfada gösterilir; başarıda ilgili bölüme dönülür. Kurulum sihirbazı (`back`
// = /app/welcome?step=…) aynı komutları kullanır ve kendi adımına döner.
import type { NextRequest } from "next/server";
import { seeOther } from "@/lib/http";
import { orgApi, setupApi } from "@/lib/setup";

const enc = encodeURIComponent;

export async function POST(req: NextRequest) {
  const f = await req.formData();
  const v = (k: string) => String(f.get(k) ?? "").trim();
  const op = v("op");
  const back = v("back").startsWith("/app/welcome") ? v("back") : null;
  const to = (q: string, section: string) => (back ? `${back}${back.includes("?") ? "&" : "?"}${q}` : `/app/settings/plan?${q}#${section}`);
  const cmd: Record<string, [string, string, unknown, string]> = {
    "year-add": ["POST", "/years", { fy: v("fy") }, "calendar"],
    "unit-add": ["POST", "/units", { name: v("name"), lead: v("lead"), members: v("members") }, "units"],
    "unit-edit": ["PUT", `/units/${enc(v("key"))}`, { name: v("name"), lead: v("lead"), members: v("members") }, "units"],
    "line-add": ["POST", "/lines", { name: v("name"), sub: v("sub") }, "business-lines"],
    "line-edit": ["PUT", `/lines/${enc(v("key"))}`, { name: v("name"), sub: v("sub") }, "business-lines"],
    "project-add": ["POST", "/projects", { name: v("name"), sub: v("sub"), line: v("line"), repo: v("repo"), parent: v("parent") }, "projects"],
    "project-edit": ["PUT", `/projects/${enc(v("key"))}`, { name: v("name"), sub: v("sub"), line: v("line"), repo: v("repo"), parent: v("parent") }, "projects"],
    "goal-add": ["POST", "/goals", { fy: v("fy"), line: v("line"), title: v("title"), unit: v("unit"), description: v("description"), target: v("target") }, "goals"],
    "goal-edit": ["PUT", `/goals/${enc(v("fy"))}/${enc(v("key"))}`, { line: v("line"), title: v("title"), unit: v("unit"), description: v("description"), target: v("target") }, "goals"],
    // Label'lar (ADR-0012) /setup altında değil: yol `@` ile başlar, API köküne gider.
    "label-add": ["POST", "@/labels", { key: v("key"), color: v("color"), description: v("description") }, "labels"],
    "label-edit": ["PUT", `@/labels/${enc(v("key"))}`, { color: v("color"), description: v("description") }, "labels"],
    "label-defaults": ["POST", "@/labels/defaults", { area: v("area") === "on" }, "labels"],
    "label-archive": ["POST", `@/labels/${enc(v("key"))}/archive`, {}, "labels"],
    "label-restore": ["POST", `@/labels/${enc(v("key"))}/restore`, {}, "labels"],
  };
  // Arşiv ve geri al (ADR-0008): her tür için aynı biçim; birim arşivinde açık işler moveTo'ya taşınır.
  const SECTION: Record<string, [string, string]> = {
    unit: ["units", "units"], line: ["lines", "business-lines"], project: ["projects", "projects"], goal: ["goals", "goals"],
  };
  for (const [kind, [base, section]] of Object.entries(SECTION)) {
    const ref = kind === "goal" ? `${enc(v("fy"))}/${enc(v("key"))}` : enc(v("key"));
    cmd[`${kind}-archive`] = ["POST", `/${base}/${ref}/archive`, kind === "unit" && v("moveTo") ? { moveTo: v("moveTo") } : {}, section];
    cmd[`${kind}-restore`] = ["POST", `/${base}/${ref}/restore`, {}, section];
  }
  const c = cmd[op];
  if (!c) return seeOther("/app/settings/plan");
  const [method, path, body, section] = c;
  const r = path.startsWith("@") ? await orgApi(method, path.slice(1), body) : await setupApi(method, path, body);
  if (!r) return seeOther("/app");
  // Başlangıç label'ları (#144): kaç tanesinin eklendiği mesajda gösterilir.
  if (r.ok && op === "label-defaults") {
    const { added } = (await r.json().catch(() => ({}))) as { added?: string[] };
    return seeOther(to(`ok=${enc(op)}&n=${added?.length ?? 0}`, section));
  }
  if (r.ok) return seeOther(to(`ok=${enc(op)}`, section));
  const { message } = (await r.json().catch(() => ({}))) as { message?: string };
  return seeOther(to(`error=${enc(message ?? "Could not save, try again.")}`, section));
}
