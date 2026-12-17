import { llmsFullTxt } from "@/lib/docs";

// Docs for agents as plain Markdown, rendered at build time from the same source as /docs.
export const dynamic = "force-static";

export function GET() {
  return new Response(llmsFullTxt(), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
