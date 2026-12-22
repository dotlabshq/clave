"use client";

// Prototipin işaretlemesi ve davranışı (generated/, prototype/plan-map.html'den üretilir).
// Görünümler M3'te React bileşenlerine bölünecek; o zamana kadar prototip spesifikasyondur.
import { useEffect } from "react";
import { markup } from "@/generated/markup";
import { mountPlanMap } from "@/generated/engine.js";
import type { Plan } from "@/lib/data";

declare global {
  // Motorun iş formu kaydederken çağırdığı kanca (prototype/plan-map.html, "Kaydet").
  // eslint-disable-next-line no-var
  var claveSaveItem: ((item: Record<string, unknown>) => Promise<{ id: string }>) | undefined;
  // Karar düğmeleri (ADR-0010): review, onay kararı, soru cevabı → /app/act. Hangi düğme görünür: plan.json `allowed`.
  // eslint-disable-next-line no-var
  var claveAct: ((a: { kind: string; id: string } & Record<string, unknown>) => Promise<Record<string, unknown>>) | undefined;
  // Eylemden sonra planı tazeler; motor PLAN'ı yerinde değiştirip yeniden çizer.
  // eslint-disable-next-line no-var
  var claveReload: (() => Promise<Plan>) | undefined;
  // Tek işi tam günlüğüyle çeker (ADR-0017); iş görünmüyorsa null.
  // eslint-disable-next-line no-var
  var claveItem: ((id: string) => Promise<{ item: Record<string, unknown>; events?: unknown[] } | null>) | undefined;
  // Canlı veri: motor başlıkta org adını gösterir, mock'a ait metinleri gizler.
  // eslint-disable-next-line no-var
  var claveLive: Live | undefined;
}

/** Canlı org bilgisi; mock veride null. `sample`: örnek (kurgusal) planla açılmış org. */
export type Live = { org: string; sample: boolean };

/** İşi /app/items üzerinden API'ye yazar; hata mesajı API'den gelir. */
async function saveItem(item: Record<string, unknown>): Promise<{ id: string }> {
  const r = await fetch("/app/items", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(item),
  });
  const out = (await r.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!r.ok || !out.id) throw new Error(out.message ?? "Could not save, try again");
  return { id: out.id };
}

async function act(a: { kind: string; id: string } & Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await fetch("/app/act", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(a) });
  const out = (await r.json().catch(() => ({}))) as { message?: string };
  if (!r.ok) throw new Error(out.message ?? "That didn't work, try again");
  return out;
}

async function reload(): Promise<Plan> {
  const r = await fetch("/app/plan.json", { cache: "no-store" });
  if (!r.ok) throw new Error("Could not reload the plan");
  return (await r.json()) as Plan;
}

async function item(id: string): Promise<{ item: Record<string, unknown>; events?: unknown[] } | null> {
  const r = await fetch(`/app/items/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Could not reload the item");
  return (await r.json()) as { item: Record<string, unknown>; events?: unknown[] };
}

/**
 * Canlı akış: /app/events (API SSE) bir değişiklik bildirince motora `clave:changed` DOM olayı gider; motor planı
 * tazeler. Art arda gelen bildirimler 400 ms'de birleşir; olayın `detail.streams`i değişen stream'lerdir, motor iş
 * stream'lerinde yalnız o işleri çeker (ADR-0017), `detail.full` ise bütün planı. Bağlantı koptuktan sonra yeniden
 * açılınca aradaki olaylar kaçmış olabilir: her yeniden bağlanmada bir kez tazelenir (tarayıcı kendisi yeniden bağlanır).
 *
 * Tarayıcı 200 olmayan bir cevaptan sonra (oturum dolunca 401, deploy sırasında 502) yeniden denemeyi bırakır ve akış
 * sessizce kapanır: pano açık kalır ama bir daha güncellenmez. Kapanınca oturuma bakılır: oturum dolmuşsa üstte "yeniden
 * giriş" şeridi çıkar; değilse akış 15 sn sonra yeniden açılır (sekme görünür olunca hemen) ve plan bir kez tazelenir.
 */
function listenChanges(): () => void {
  if (typeof EventSource === "undefined") return () => {};
  let timer: ReturnType<typeof setTimeout> | undefined, retry: ReturnType<typeof setTimeout> | undefined;
  let opened = false, stopped = false, es: EventSource | null = null;
  let streams = new Set<string>(), full = false;
  const notify = (ev?: Event) => {
    let s = "";
    try { s = String((JSON.parse((ev as MessageEvent | undefined)?.data ?? "{}") as { stream?: unknown }).stream ?? "") } catch { /* bozuk bildirim: baştan */ }
    if (s) streams.add(s); else full = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const detail = { streams: [...streams], full };
      streams = new Set(); full = false;
      document.dispatchEvent(new CustomEvent("clave:changed", { detail }));
    }, 400);
  };
  const open = () => {
    if (stopped) return;
    clearTimeout(retry);
    es?.close();
    es = new EventSource("/app/events");
    es.addEventListener("change", notify);
    es.onopen = () => { if (opened) notify(); opened = true; };   // yeniden bağlanınca kaçan olaylar: bütün plan
    es.onerror = () => { if (es?.readyState === EventSource.CLOSED) void closed(); };
  };
  const closed = async () => {
    if (stopped) return;
    const r = await fetch("/app/plan.json", { cache: "no-store" }).catch(() => null);
    if (r?.status === 401) return expired();
    retry = setTimeout(open, 15_000);
  };
  const onVisible = () => { if (document.visibilityState === "visible" && es?.readyState === EventSource.CLOSED) open() };
  document.addEventListener("visibilitychange", onVisible);
  open();
  return () => {
    stopped = true;
    clearTimeout(timer); clearTimeout(retry);
    es?.close();
    document.removeEventListener("visibilitychange", onVisible);
    document.getElementById("clave-expired")?.remove();
  };
}

/** Oturum doldu: pano artık güncellenmiyor; bunu söyleyen ve yeniden girişe götüren şerit. */
function expired() {
  if (document.getElementById("clave-expired")) return;
  const bar = document.createElement("div");
  bar.id = "clave-expired";
  bar.setAttribute("role", "alert");
  bar.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:1000;padding:10px 16px;background:#b4532a;color:#fff;font:500 15px/1.4 system-ui,sans-serif;text-align:center";
  const back = encodeURIComponent(location.pathname + location.search);
  bar.innerHTML = `Your session expired, so the plan no longer updates. <a href="/login?returnTo=${back}" style="color:#fff;font-weight:700;text-decoration:underline">Sign in again</a>`;
  document.body.appendChild(bar);
}

export function PlanMap({ plan, live }: { plan: Plan; live: Live | null }) {
  const org = live?.org, sample = live?.sample;
  useEffect(() => {
    // Mock veride kanca yok: kayıt ve kararlar yalnız sayfada kalır (prototip davranışı); canlı akış da yok.
    let stop = () => {};
    if (org !== undefined) {
      globalThis.claveSaveItem = saveItem;
      globalThis.claveAct = act;
      globalThis.claveReload = reload;
      globalThis.claveItem = item;
      globalThis.claveLive = { org, sample: !!sample };
      stop = listenChanges();
    }
    // Motor PLAN'ı yerinde değiştirir (onay, durum, yeni iş); her mount temiz kopyayla başlar.
    const unmount = mountPlanMap(structuredClone(plan));
    return () => {
      stop();
      unmount()
      globalThis.claveSaveItem = undefined; globalThis.claveAct = undefined; globalThis.claveReload = undefined; globalThis.claveItem = undefined; globalThis.claveLive = undefined;
    };
  }, [plan, org, sample]);
  return <div dangerouslySetInnerHTML={{ __html: markup }} />;
}
