"use client";
// Kayıt bitti (kişinin ilk org'u açıldı, /app/orgs): adreste `?signup=1` (lib/signup). Bileşen işareti okur, adresten
// hemen siler (geri tuşu ve yenileme olayı tekrarlamaz) ve sayaca tek bir `signup` olayı gönderir. Olayda kişi, org ya
// da başka bir özellik yok. İşaret yoksa hiçbir şey yüklenmez.
import { useEffect, useState } from "react";
import { Analytics } from "@/components/site/Analytics";
import { SIGNUP_PARAM } from "@/lib/signup";

export function SignupMark() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get(SIGNUP_PARAM) !== "1") return;
    url.searchParams.delete(SIGNUP_PARAM);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setOn(true);
  }, []);
  return on ? <Analytics event="signup" /> : null;
}
