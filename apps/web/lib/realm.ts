// Realm'in kendi sayfaları (#173): org-service sayfaları /org'da, iam-service'in
// hesap sayfaları /account'ta, auth'un giriş/çıkışı /auth'ta, hepsi clave ile aynı origin'de (gateway yayınlar).
// clave bu ekranları çizmez; returnTo ile bağlantı verir, sayfa "← Back to clave" gösterir. Org seçen ya da açan
// sayfa returnTo'ya `org=<id>` ekleyerek döner (/app/org onu kabul eder).
//
// REALM_PAGES=1 olmadan kapalı: prod bugün auth 1.1 / org 0.8 üzerinde, o sayfalar yok.

export const realmPages = () => process.env.REALM_PAGES === "1";

/** clave'in metinleri İngilizce (ADR-0011); realm sayfaları dili bw_lang cookie'sinde hatırlar. */
const LANG = "en";

const query = (returnTo: string) => new URLSearchParams({ returnTo, lang: LANG }).toString();

export type OrgPage = "choose" | "new" | "invitations-to-me" | "members" | "invitations" | "settings" | "agents";

/** org-service sayfası: `choose`/`new`/`invitations-to-me` org'suz, diğerleri org'un slug'ı ya da id'siyle. */
export function orgPagePath(page: OrgPage, o: { org?: string; returnTo: string }): string {
  const path =
    page === "choose" || page === "new" ? `/org/${page}`
      : page === "invitations-to-me" ? "/org/choose" // org 0.16: sana gelen davetler seçim sayfasının başında; liste sayfası yok
        : `/org/${encodeURIComponent(o.org ?? "")}/${page}`;
  return `${path}?${query(o.returnTo)}`;
}

export type AccountPage = "profile" | "tokens" | "agents" | "keys" | "security";

/** iam-service'in hesap sayfası (kişinin kendisi; org anahtarları da burada, org seçilerek). */
export function accountPagePath(page: AccountPage, o: { returnTo: string }): string {
  return `${page === "profile" ? "/account" : `/account/${page}`}?${query(o.returnTo)}`;
}

/** auth'un girişi (realm'in çerçevesinde, IdP düğmeleriyle); clave /login oraya yönlendirir. */
export const realmLoginPath = (returnTo = "/app") => `/auth/login?${query(returnTo)}`;

/** auth'un çıkışı: realm sayfalarıyla aynı oturumu kapatır. */
export const realmLogoutPath = (returnTo = "/") => `/auth/logout?returnTo=${encodeURIComponent(returnTo)}`;
