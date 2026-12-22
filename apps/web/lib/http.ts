// Route handler yanıtları. Yönlendirme GÖRELİ: Next standalone 0.0.0.0'da dinler ve Traefik'in
// arkasındadır, `new URL(path, req.url)` tarayıcıyı http://0.0.0.0:3000'e gönderirdi. Göreli
// Location'ı tarayıcı bulunduğu adrese göre çözer.
import { NextResponse } from "next/server";
import { ORG_COOKIE } from "@/lib/orgs";
import { SIGNUP_COOKIE } from "@/lib/signup";

/** 303: POST'tan sonra GET ile `path`'e. */
export const seeOther = (path: string) => new NextResponse(null, { status: 303, headers: { Location: path } });

/** Aktif org tercihi (yetki değil; API her istekte PDP'ye sorar). */
export function setOrgCookie(res: NextResponse, slug: string): NextResponse {
  res.cookies.set(ORG_COOKIE, slug, {
    httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}

/**
 * Bir sonraki sayfaya tek seferlik mesaj (ör. eklentinin limit mesajı): adreste değil, kısa ömürlü HttpOnly cookie'de.
 * Adreste taşınan metin, başkasının hazırladığı bir bağlantıyla clave'in sayfasında gösterilebilirdi.
 */
export const FLASH_COOKIE = "clave_flash";
export function setFlash(res: NextResponse, message: string, path: string): NextResponse {
  res.cookies.set(FLASH_COOKIE, message.slice(0, 500), {
    httpOnly: true, sameSite: "lax", path, secure: process.env.NODE_ENV === "production", maxAge: 60,
  });
  return res;
}

/** Kayıt bitti işareti (lib/signup, SignupMark): 10 dakika, yalnız "1". */
export function setSignupMark(res: NextResponse): NextResponse {
  res.cookies.set(SIGNUP_COOKIE, "1", { sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 600 });
  return res;
}

/** Tarayıcının gördüğü origin (Traefik'in arkasında x-forwarded-*). Örnek komutlar için. */
export function publicOrigin(h: Headers): string {
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
