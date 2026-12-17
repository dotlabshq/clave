import { PlanMap } from "@/components/PlanMap";
import { SetupStrip } from "@/components/SetupStrip";
import { dataMode, loadPlan } from "@/lib/data";
import { activeOrg } from "@/lib/orgs";
import { canEdit } from "@/lib/setup";
import { getAccessToken } from "@/lib/session";

// Veri her istekte okunur: mock dosyası ya da API değişince yeniden build gerekmez.
export const dynamic = "force-dynamic";

export default async function Dashboard() {
  // Next layout ile sayfayı eşzamanlı render eder: oturum ya da org yoksa layout yönlendirir veya boş
  // durumu gösterir, sayfa yine de çalışır. O durumda hata fırlatmadan çık (log gürültüsü olmasın).
  const [org, token] = await Promise.all([activeOrg(), getAccessToken()]);
  const live = dataMode() === "live";
  if (live && (!token || !org)) return null;
  const plan = await loadPlan(token, org?.slug ?? null);
  // Yeni bir org'un planı boştur: prototip motoru en az bir yıl bekler (L0 ızgarası yıldan kurulur) ve
  // iş kolu yoksa haritanın satırı olmaz. Kurulum sahip ve yöneticilere açık.
  const years = (plan.years as Record<string, { goals?: unknown[] }> | undefined) ?? {};
  const lines = (plan.lines as unknown[] | undefined) ?? [];
  if (Object.keys(years).length === 0 || lines.length === 0) {
    return (
      <main className="app-empty">
        <h1>No plan for {org?.name ?? "this org"} yet</h1>
        <p>The plan shows up here once business lines, units and goals are set up. The setup takes about two minutes.</p>
        {canEdit(org?.role) ? (
          <a className="app-btn" href="/app/welcome">Start setup</a>
        ) : (
          <p className="app-note">The org's owners and admins set up the plan.</p>
        )}
      </main>
    );
  }
  // Harita çalışıyor ama plan eksikse sahip/yöneticiye şerit; tamamsa hiçbir kurulum öğesi yok.
  const thisYear = String(new Date().getUTCFullYear());
  const steps = [
    { label: "business line", done: lines.length > 0 },
    { label: "unit", done: Object.keys((plan.units as object | undefined) ?? {}).length > 0 },
    { label: `${thisYear} goal`, done: (years[thisYear]?.goals?.length ?? 0) > 0 },
  ];
  const strip = live && org && canEdit(org.role) && steps.some((s) => !s.done);
  return (
    <>
      {strip && <SetupStrip orgId={org.id} steps={steps} />}
      <PlanMap plan={plan} live={live ? { org: org!.name, sample: !!org!.sample } : null} />
    </>
  );
}
