import { gettingStartedAiMd } from "@/lib/docs";

// Kullanıcının kendi projesinde clave'i kurması için AI agent'a verilen rehber (content/docs/getting-started-ai.md); clave'in
// kendi AGENTS.md'si değil. bağlantı (giriş), proje, oturum ve iş döngüsü. Düz Markdown.
export const dynamic = "force-static";

export function GET() {
  return new Response(gettingStartedAiMd(), { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
