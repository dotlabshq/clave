// Canlı akış (ROADMAP M2'nin kalanı): `GET /events`, org'un olay günlüğünü SSE ile dinler. Pano yenilemeden güncellenir.
//
// İstemciye olayın kendisi değil, "bir şey değişti" bildirimi gider: `{seq, type, stream}`. Payload ve aktör
// gitmez; istemci plan.json'ı yeniden okur, böylece rol süzgeci (planForRole) ve görünen adlar tek yerde kalır.
// Bildirimin `id:`si globalSeq'tir; tarayıcı yeniden bağlanınca bir kez tazelemek yeter (sıra numarası bilgi için).
//
// foldbase'e tenant başına tek abonelik (EventHub): dinleyen ilk istemci açar, sonuncusu kapatır. foldbase'in kendi
// yeniden bağlanması token süresi dolunca (10 dk, src/foldbase.ts) takılabilir; hata gelince abonelik taze
// istemciyle yeniden açılır. Traefik/Flect için 25 sn'de bir `: ping`.
import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import type { StoredEvent } from '@baseworks/foldbase'
import type { FoldBaseSource } from './foldbase'

export const PING_MS = 25_000
const RETRY_MS = 2_000
const LIMIT = 10_000 // plan.ts ile aynı üst sınır; büyüyünce sayfalama

type Listener = (e: StoredEvent) => void
interface Sub { close: () => void; listeners: Set<Listener> }

/** Tenant başına tek foldbase aboneliği; dinleyici kalmayınca kapanır, hata gelince taze istemciyle yeniden açılır. */
export class EventHub {
  private subs = new Map<string, Sub>()
  constructor(private readonly fb: FoldBaseSource) {}

  private open(tenant: string, listeners: Set<Listener>): Sub {
    let live = true
    let handle: { close: () => void } | undefined
    let timer: NodeJS.Timeout | undefined
    const sub: Sub = { listeners, close: () => { live = false; clearTimeout(timer); handle?.close() } }
    const fail = (err: unknown) => {
      if (!live) return
      console.warn(`clave-api: /events foldbase subscription dropped (${tenant}): ${(err as Error).message}; reopening`)
      live = false
      handle?.close()
      timer = setTimeout(() => {
        if (this.subs.get(tenant) !== sub || listeners.size === 0) return
        this.subs.set(tenant, this.open(tenant, listeners))
      }, RETRY_MS)
    }
    void (async () => {
      // foldbase `subscribe` baştan oynatır: önce günlüğün ucunu bul, oradan sonrasını dinle (plan.json da aynı okumayı yapar).
      const all = await this.fb(tenant).readAll({ fromGlobalSeq: 0, limit: LIMIT })
      if (!live) return
      const from = all.length ? all[all.length - 1]!.globalSeq + 1 : undefined
      handle = this.fb(tenant).subscribe(from === undefined ? {} : { fromGlobalSeq: from }, (e) => { for (const f of listeners) f(e) }, fail)
      if (!live) handle.close()
    })().catch(fail)
    return sub
  }

  /** Dinlemeye başla; dönen fonksiyon dinlemeyi bırakır. */
  listen(tenant: string, l: Listener): () => void {
    let s = this.subs.get(tenant)
    if (!s) {
      s = this.open(tenant, new Set())
      this.subs.set(tenant, s)
    }
    const sub = s
    sub.listeners.add(l)
    return () => {
      sub.listeners.delete(l)
      if (sub.listeners.size === 0 && this.subs.get(tenant) === sub) { sub.close(); this.subs.delete(tenant) }
    }
  }

  /** Açık abonelik sayısı (test ve sağlık için). */
  get size(): number { return this.subs.size }
}

/** `GET /events`: SSE. Önünde orgScoped (orgId). Her org üyesi dinler; viewer da (bildirimde içerik yok). */
export function eventRoutes(hub: EventHub) {
  const app = new Hono()
  app.get('/', (c: Context) => {
    const tenant = c.get('orgId') as string
    // Traefik ve tarayıcı ara belleklemesin; Nginx türü vekiller için X-Accel-Buffering.
    c.header('Cache-Control', 'no-cache, no-transform')
    c.header('X-Accel-Buffering', 'no')
    return streamSSE(c, async (stream) => {
      let done = false
      const stop = () => { done = true }
      stream.onAbort(stop)
      const off = hub.listen(tenant, (e) => {
        if (done) return
        void stream.writeSSE({
          id: String(e.globalSeq), event: 'change',
          data: JSON.stringify({ seq: e.globalSeq, type: e.type, stream: e.streamId }),
        }).catch(stop)
      })
      try {
        // İlk satır başlıkları hemen gönderir: tarayıcı `open` alır, vekil bağlantıyı akış sayar.
        await stream.writeSSE({ event: 'hello', data: JSON.stringify({ org: tenant }) })
        while (!done && !stream.aborted && !stream.closed) {
          await stream.sleep(PING_MS)
          if (done || stream.aborted || stream.closed) break
          await stream.write(': ping\n\n')
        }
      } finally {
        done = true
        off()
      }
    })
  })
  return app
}
