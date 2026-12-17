// Kişiler ve davetler: API /people (aktif org) ve /invitations (girenin kendi davetleri). Kurallar
// org-service'te; burası yalnız okur ve form komutlarını iletir.
import { cache } from "react";
import { orgApi } from "@/lib/setup";
import { getAccessToken } from "@/lib/session";

export type Member = { user_id: string; role: string; email?: string; name?: string };
export type Invitation = {
  id: string; email: string; role: string; created_at: number;
  invited_by_email?: string; invited_by_name?: string; org_name?: string; org_slug?: string;
};
export type People = { members: Member[]; invitations: Invitation[]; manage: boolean };

const apiBase = () => (process.env.API_SERVICE_URL ?? process.env.API_URL ?? "").replace(/\/+$/, "");

export async function loadPeople(): Promise<People> {
  const r = await orgApi("GET", "/people");
  if (!r?.ok) throw new Error(`people: HTTP ${r?.status ?? "no session"}`);
  return r.json();
}

/** Org bağlamı olmadan, girenin kendi token'ıyla (davet edilen henüz hiçbir org'da olmayabilir). */
export async function userApi(method: string, path: string): Promise<Response | null> {
  const token = await getAccessToken();
  if (!token) return null;
  return fetch(`${apiBase()}${path}`, { method, cache: "no-store", headers: { authorization: `Bearer ${token}` } });
}

/** Bekleyen davetlerin; hata olursa boş (menü ve boş durum bunun yüzünden kırılmasın). */
export const myInvitations = cache(async (): Promise<Invitation[]> => {
  const r = await userApi("GET", "/invitations").catch(() => null);
  if (!r?.ok) return [];
  return ((await r.json()) as { invitations: Invitation[] }).invitations;
});
