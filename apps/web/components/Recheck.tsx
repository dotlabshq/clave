"use client";
// Ödeme onayı beklenirken sayfayı birkaç saniyede bir yeniden yükler (deneme sayısı ?n= ile; sınır sayfada).
import { useEffect } from "react";

export function Recheck({ seconds, n }: { seconds: number; n: number }) {
  useEffect(() => {
    const t = setTimeout(() => {
      const u = new URL(window.location.href);
      u.searchParams.set("n", String(n));
      window.location.replace(u.toString());
    }, seconds * 1000);
    return () => clearTimeout(t);
  }, [seconds, n]);
  return null;
}
