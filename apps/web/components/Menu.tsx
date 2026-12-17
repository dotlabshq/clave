"use client";

// Açılır menü: <details> (JS'siz de açılır/kapanır); dışarı tıklayınca ve Esc'te kapanır.
import { useEffect, useRef } from "react";

export function Menu({ label, className, align = "left", children }: {
  label: React.ReactNode; className?: string; align?: "left" | "right"; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const d = ref.current;
      if (!d?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", close); };
  }, []);
  return (
    <details ref={ref} className={`menu ${className ?? ""}`}>
      <summary>{label}</summary>
      <div className={`menu-pop ${align}`} role="menu">{children}</div>
    </details>
  );
}
