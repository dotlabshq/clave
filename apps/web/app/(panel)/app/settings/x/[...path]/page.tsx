// Bir eklentinin sayfası (/app/settings/x/<ad>/…): eklentinin ucunu aktif org adına çağırır. Cevap { url } ise
// tarayıcı oraya gider (ör. faturalamanın ödeme sayfası); değilse eklentinin mesajı burada gösterilir.
import { redirect } from "next/navigation";
import { apiPathOf } from "@/lib/extensions";
import { orgApi } from "@/lib/setup";
import "../../plan/setup.css";

export const dynamic = "force-dynamic";

export default async function ExtensionPage({ params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const api = apiPathOf(`/v1/x/${path.map(encodeURIComponent).join("/")}`);
  if (!api) redirect("/app/settings");
  const r = await orgApi("GET", api).catch(() => null);
  const body = (r ? await r.json().catch(() => null) : null) as { url?: unknown; message?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url : null;
  if (r?.ok && url && /^https?:\/\//.test(url)) redirect(url);
  const message = typeof body?.message === "string" && body.message
    ? body.message
    : r?.status === 404 ? "This page is not available here." : "This page could not be opened. Try again in a moment.";
  return (
    <div className="setup">
      <p className="setup-msg err" role="alert">{message}</p>
      <p><a href="/app/settings">Back to settings</a></p>
    </div>
  );
}
