import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // Monorepo kökü: standalone çıktı workspace düzenini korur (server apps/web/server.js'te).
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  // Prod'da /v1/auth'u Traefik aynı origin'de auth-service'e yönlendirir; Next onu hiç görmez.
  // Yerelde aynı origin'i bu rewrite sağlar (Traefik gibi /v1/auth önekini siler). AUTH_ORIGIN
  // imaj build'inde yoktur, bu yüzden prod imajında rewrite oluşmaz.
  // /v1/mcp rewrite değil, route handler (app/v1/mcp/[[...path]]/route.ts, #65): prod'da api düşükken Traefik yolu web'e
  // düşürür; handler JSON-RPC 503 döner, HTML 404 değil. Yerelde aynı handler API_URL'e geçirir (çalışma zamanı env).
  async rewrites() {
    const auth = process.env.AUTH_ORIGIN;
    return auth ? [{ source: "/v1/auth/:path*", destination: `${auth.replace(/\/+$/, "")}/:path*` }] : [];
  },
};

export default nextConfig;
