#!/usr/bin/env node
// prototype/plan-map.html → apps/web/generated/{prototype.css, markup.ts, engine.js}
// Prototip M3'e kadar UI'ın canlı spesifikasyonu (AGENTS.md); web onu kopyalamaz, buradan üretir.
// Çıktı .gitignore'da; predev/prebuild her seferinde yeniden üretir.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../../../prototype/plan-map.html", import.meta.url));
const out = fileURLToPath(new URL("../generated/", import.meta.url));
const html = readFileSync(src, "utf8");
const HEADER = "// GENERATED from prototype/plan-map.html by apps/web/scripts/sync-prototype.mjs — do not edit\n";

function between(s, a, b, from = 0) {
  const i = s.indexOf(a, from);
  if (i < 0) throw new Error(`sync-prototype: "${a}" bulunamadı`);
  const j = s.indexOf(b, i + a.length);
  if (j < 0) throw new Error(`sync-prototype: "${b}" bulunamadı`);
  return { text: s.slice(i + a.length, j), end: j };
}

// 1) CSS
const css = between(html, "<style>\n", "</style>");

// 2) İşaretleme: </style> ile <script> arası
const markup = between(html, "</style>\n", '<script type="module">', css.end);

// 3) Davranış: PLAN fetch bloğundan sonrası, mountPlanMap(PLAN) içine sarılır
const script = between(html, '<script type="module">', "</script>", markup.end).text;
const fetchStart = script.indexOf("const PLAN = await");
const fetchEnd = script.indexOf("\n});\n", fetchStart);
if (fetchStart < 0 || fetchEnd < 0) throw new Error("sync-prototype: PLAN fetch bloğu bulunamadı");
let body = script.slice(fetchEnd + "\n});\n".length);

// Dinleyiciler kayda alınır ki unmount'ta (ve React StrictMode'un çift mount'unda) sökülebilsin.
const total = (body.match(/\.addEventListener\(/g) ?? []).length;
let wrapped = 0;
body = body.replace(/(document|window|\$\("[^"]+"\))\.addEventListener\(/g, (_, target) => {
  wrapped++;
  return `__on(${target},`;
});
if (wrapped !== total) throw new Error(`sync-prototype: ${total - wrapped} addEventListener sarılamadı`);
if (!/\bconst mo=new MutationObserver\(/.test(body)) throw new Error("sync-prototype: MutationObserver `mo` bulunamadı");

const engine = `${HEADER}/* eslint-disable */
export function mountPlanMap(PLAN) {
const __ls = [];
const __on = (t, e, f) => { t.addEventListener(e, f); __ls.push([t, e, f]); };
${body}
return () => { for (const [t, e, f] of __ls) t.removeEventListener(e, f); mo.disconnect(); };
}
`;

mkdirSync(out, { recursive: true });
writeFileSync(out + "prototype.css", `/* GENERATED from prototype/plan-map.html — do not edit */\n${css.text}`);
writeFileSync(out + "markup.ts", `${HEADER}export const markup = ${JSON.stringify(markup.text)};\n`);
writeFileSync(out + "engine.js", engine);
writeFileSync(out + "engine.d.ts", `${HEADER}export function mountPlanMap(plan: unknown): () => void;\n`);
console.log(`sync-prototype: css ${css.text.length}B, markup ${markup.text.length}B, engine ${body.length}B, ${wrapped} dinleyici`);
