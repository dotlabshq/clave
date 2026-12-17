import { reference } from "@/lib/site";

// The generated reference (tools/docs), as JSON for agents and tools.
export const dynamic = "force-static";

export function GET() {
  return Response.json(reference);
}
