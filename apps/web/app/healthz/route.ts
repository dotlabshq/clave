// Flect (Nomad/Consul) health check'i: GET /healthz, 15 sn'de bir.
import { dataMode } from "@/lib/data";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ ok: true, service: "clave-web", data: dataMode() });
}
