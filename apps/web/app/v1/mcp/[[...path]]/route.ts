// /v1/mcp → clave-api (#65). Prod'da Traefik /v1/mcp'yi doğrudan api'ye yönlendirir; api'nin sağlıklı instance'ı yokken
// (deploy) yol web'in catch-all'ına düşer ve eskiden Next'in HTML 404'ü dönerdi. MCP istemcileri HTML'den anlam çıkaramaz;
// burası isteği iç ağdan api'ye geçirir, api'ye ulaşamazsa JSON-RPC 503 döner (istemci yeniden dener). Yerelde aynı
// handler API_URL'e geçirir (eski next.config rewrite'ının yerini aldı: build-time env yerine çalışma zamanı).
import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const apiBase = () => (process.env.API_SERVICE_URL ?? process.env.API_URL ?? "").replace(/\/+$/, "");
const FORWARD = ["authorization", "content-type", "accept", "x-org-id", "mcp-session-id", "mcp-protocol-version", "last-event-id"];

const rpcError = (status: number, code: number, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: null }), {
    status, headers: { "content-type": "application/json", ...headers },
  });

async function proxy(req: NextRequest, ctx: { params: Promise<{ path?: string[] }> }) {
  const api = apiBase();
  // Adres yok: Flect kardeş adresini henüz vermedi (deploy ya da bakım penceresi, Consul kaydı yeniden oluşuyor).
  if (!api) return rpcError(503, -32000, "clave-api has no address yet (deploy or maintenance in progress); try again in a minute", { "retry-after": "30" });
  const { path = [] } = await ctx.params;
  const url = new URL(req.url);
  const target = `${api}/${path.map(encodeURIComponent).join("/")}${url.search}`;
  const headers = new Headers();
  for (const h of FORWARD) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  // Gateway'in yaptığı gibi: bu yoldan gelen istek dışarıdan, api iç uçları (/admission) buna cevap vermez.
  headers.set("x-forwarded-prefix", "/v1/mcp");
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
  let res: Response;
  try {
    res = await fetch(target, { method: req.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(60_000) });
  } catch {
    // api yeniden başlıyor (deploy): JSON-RPC hata, kısa bekleme önerisi.
    return rpcError(503, -32000, "clave-api is not reachable right now (deploying); try again in a few seconds", { "retry-after": "5" });
  }
  const out = new Headers();
  for (const h of ["content-type", "mcp-session-id", "mcp-protocol-version", "allow", "retry-after", "cache-control"]) {
    const v = res.headers.get(h); if (v) out.set(h, v);
  }
  return new Response(res.body, { status: res.status, headers: out });
}

export { proxy as GET, proxy as POST, proxy as DELETE, proxy as HEAD, proxy as OPTIONS };
