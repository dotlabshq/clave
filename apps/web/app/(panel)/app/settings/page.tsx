import { redirect } from "next/navigation";
import { activeOrg } from "@/lib/orgs";
import { realmPages } from "@/lib/realm";
import { canEdit } from "@/lib/setup";

export const dynamic = "force-dynamic";

// Sahip/yönetici Plan'a, diğerleri Org'a (realm sayfalarıyla Org yok: Projects'e).
export default async function Settings() {
  const org = await activeOrg();
  redirect(canEdit(org?.role) ? "/app/settings/plan" : realmPages() ? "/app/settings/projects" : "/app/settings/org");
}
