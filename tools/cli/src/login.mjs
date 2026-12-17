// Tarayıcıyla giriş: auth-service'in CLI cihaz akışı. /start bir onay adresi verir, kişi tarayıcıda clave'e
// girip onaylar, /poll kişi token'ını döner (24 saat). Token yalnız bellekte tutulur, diske yazılmaz.
import { spawn } from "node:child_process";

export function openBrowser(url) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  // Tarayıcı yoksa (container, SSH) spawn ENOENT'i senkron değil `error` olayıyla verir: dinlenmezse süreç düşer.
  // Bağlantı zaten ekranda; açılamaması hata değildir.
  try {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch { return false; }
}

export async function deviceLogin({ auth, log, open = openBrowser, fetchImpl = fetch, interval = 2000, timeout = 600_000 }) {
  const r = await fetchImpl(`${auth}/start`);
  if (!r.ok) throw new Error(`Sign-in could not start (HTTP ${r.status})`);
  const { state, url } = await r.json();
  log(`Sign in to clave in your browser:\n  ${url}`);
  if (open) open(url);
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    await new Promise((res) => setTimeout(res, interval));
    const p = await fetchImpl(`${auth}/poll/${encodeURIComponent(state)}`).then((x) => x.json()).catch(() => ({ status: "pending" }));
    if (p.status === "done" && p.token) return p.token;
    if (p.status === "expired") throw new Error("The sign-in link expired. Run the command again.");
  }
  throw new Error("Timed out waiting for the sign-in.");
}
