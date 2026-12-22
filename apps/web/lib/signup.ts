// Kayıt işareti: kişinin ilk org'u açılınca /app/orgs bir sonraki panel adresine `?signup=1` ekler; SignupMark onu
// okur, adresten hemen siler (history.replaceState) ve sayaca tek bir `signup` olayı gönderir. Değer herkes için
// aynı, başka bir işe kullanılmaz; çerez ya da local storage yok (compliance, 2026-12-22).
export const SIGNUP_PARAM = "signup";

/** `path`'e kayıt işaretini ekler. */
export function withSignupFlag(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${SIGNUP_PARAM}=1`;
}
