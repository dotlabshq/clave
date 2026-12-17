// Motor bir eylemden sonra planı buradan tazeler (`globalThis.claveReload`): aynı plan.json, oturumun token'ıyla.
import { NextResponse } from "next/server";
import { orgApi } from "@/lib/setup";

export async function GET() {
  const r = await orgApi("GET", "/plan.json");
  if (!r) return NextResponse.json({ error: "unauthenticated", message: "Your session expired, sign in again" }, { status: 401 });
  return NextResponse.json(await r.json().catch(() => ({})), { status: r.status });
}
