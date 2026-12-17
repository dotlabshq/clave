import { upgradeMd } from "@/lib/docs";

// Token'lı eski kurulumdan girişe ve agent'lara geçiş rehberi (content/docs/upgrade.md): kullanıcı kendi AI agent'ına verir,
// agent kişisiyle birlikte eski kurulumu bulur ve düzeltir. Düz Markdown.
export const dynamic = "force-static";

export function GET() {
  return new Response(upgradeMd(), { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
