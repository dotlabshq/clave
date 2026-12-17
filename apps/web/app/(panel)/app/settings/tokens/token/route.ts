// Kişisel token üret (TokenIssuer, JSON): secret yalnız bu yanıtta, web'de saklanmaz.
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { orgApi } from "@/lib/setup";

export async function POST(req: NextRequest) {
  const { name } = (await req.json().catch(() => ({}))) as { name?: string };
  const r = await orgApi("POST", "/me/tokens", { name: name ?? "" });
  if (!r) return NextResponse.json({ message: "Your session expired, sign in again" }, { status: 401 });
  return NextResponse.json(await r.json().catch(() => ({})), { status: r.status, headers: { "cache-control": "no-store" } });
}
