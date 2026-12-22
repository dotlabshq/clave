"use client";
// Kayıt bitti (kişinin ilk org'u açıldı, /app/orgs): sayaca tek bir `signup` olayı. İşaret kısa ömürlü bir
// cookie'de (SIGNUP_COOKIE); bu bileşen onu hemen siler, böylece sayfa yenilenince olay tekrar gitmez.
// Olayda kişi, org ya da başka bir özellik yok.
import { useEffect } from "react";
import { Analytics } from "@/components/site/Analytics";
import { SIGNUP_COOKIE } from "@/lib/signup";

export function SignupMark() {
  useEffect(() => {
    document.cookie = `${SIGNUP_COOKIE}=; Max-Age=0; Path=/`;
  }, []);
  return <Analytics event="signup" />;
}
