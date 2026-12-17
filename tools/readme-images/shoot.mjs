// README ekran görüntüleri (docs/images): yerel realm + DEMO_MODE ile açılmış örnek org, macOS Chrome.
// Headless Chrome (CDP) ile panel ekran görüntüleri: oturum cookie'si curl jar'ından, 2x, açık/koyu.
//   node shoot.mjs <cookie jar> <shots.json> <out dir>
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [jar, spec, out] = process.argv.slice(2)
const shots = JSON.parse(readFileSync(spec, 'utf8'))
const port = 9333
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'shoot-'))}`,
  '--hide-scrollbars', '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let page
for (let i = 0; i < 50 && !page; i++) {
  await sleep(200)
  try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page') } catch {}
}
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let seq = 0; const wait = new Map()
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id) } })
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; wait.set(id, (d) => d.error ? rej(new Error(method + ': ' + d.error.message)) : res(d.result)); ws.send(JSON.stringify({ id, method, params })) })
await cdp('Network.enable')
for (const line of readFileSync(jar, 'utf8').split('\n')) {
  const f = line.replace(/^#HttpOnly_/, '').split('\t')
  if (f.length < 7 || line.startsWith('# ')) continue
  await cdp('Network.setCookie', { name: f[5], value: f[6], domain: f[0].replace(/^\./, ''), path: f[2], httpOnly: line.startsWith('#HttpOnly_') })
}
for (const s of shots) {
  for (const scheme of s.schemes ?? ['light', 'dark']) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: s.width ?? 1280, height: s.height ?? 800, deviceScaleFactor: 2, mobile: false })
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] })
    await cdp('Page.navigate', { url: s.url })
    await sleep(s.load ?? 3500)
    if (s.js) {
      const r = await cdp('Runtime.evaluate', { expression: s.js, awaitPromise: true, returnByValue: true })
      if (r.result?.value !== undefined) console.log(s.name, "js =>", r.result.value)
      if (r.exceptionDetails) console.error(s.name, 'js:', r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      await sleep(s.after ?? 1200)
    }
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(out, `${s.name}-${scheme}.png`), Buffer.from(data, 'base64'))
    console.log('wrote', `${s.name}-${scheme}.png`)
  }
}
ws.close(); chrome.kill()
