// Org değiştirme: /app/org?ref=<slug> → tercih cookie'si, sonra panel. Yetki API'de (PDP);
// burada yalnız kullanıcının kendi org listesinde olan bir org kabul edilir.
import type { NextRequest } from "next/server";
import { listOrgs } from "@/lib/orgs";
import { seeOther, setOrgCookie } from "@/lib/http";

export async function GET(req: NextRequest) {
  // org-service sayfaları (choose, new, davet kabulü) returnTo'ya `org=<id>` ekleyerek döner (#173).
  const ref = req.nextUrl.searchParams.get("ref") ?? req.nextUrl.searchParams.get("org") ?? "";
  const org = (await listOrgs()).find((o) => o.slug === ref || o.id === ref);
  const res = seeOther("/app");
  return org ? setOrgCookie(res, org.slug) : res;
}
