"use client";

// Plan eksikken haritanın üstündeki şerit: neyin eksik olduğu ve kurulum sihirbazı (/app/welcome). Kapatılırsa bu
// tarayıcıda o org için bir daha görünmez (yalnız bir kolaylık; kurulum her zaman Ayarlar'da).
import { useEffect, useState } from "react";

export function SetupStrip({ orgId, steps }: { orgId: string; steps: Array<{ label: string; done: boolean }> }) {
  const key = `clave.setupStrip.${orgId}`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try { setHidden(localStorage.getItem(key) === "hidden"); } catch { setHidden(false); }
  }, [key]);
  if (hidden) return null;
  const done = steps.filter((s) => s.done).length;
  const close = () => {
    try { localStorage.setItem(key, "hidden"); } catch { /* yalnız bu oturum */ }
    setHidden(true);
  };
  return (
    <div className="setup-strip" role="status">
      <span><b>Finish setup · {done}/{steps.length}</b></span>
      <span className="setup-strip-steps">
        {steps.map((s) => <span key={s.label} className={s.done ? "done" : ""}>{s.done ? "✓" : "○"} {s.label}</span>)}
      </span>
      <a href="/app/welcome">Continue setup</a>
      <button type="button" onClick={close} aria-label="Close the bar">×</button>
    </div>
  );
}
