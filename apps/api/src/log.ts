// Tenant olay günlüğünü sayfalanarak okuma (ADR-0017 madde 4). foldbase `readAll` bir istekte en çok 10.000 olay döner
// ve `fromGlobalSeq`'ten SONRAKİLERİ verir; baştan tek istek en eski 10.000 olaydır, sınırı geçen org'da en yenileri düşer.
import type { FoldBase, StoredEvent } from '@baseworks/foldbase'

export const PAGE = 10_000 // foldbase readAll / readStream üst sınırı

/** Tenant'ın bütün olayları, global sırayla. */
export async function readLog(fb: FoldBase): Promise<StoredEvent[]> {
  const out: StoredEvent[] = []
  for (let from = 0; ;) {
    const page = await fb.readAll({ fromGlobalSeq: from, limit: PAGE })
    for (const e of page) out.push(e)
    if (page.length < PAGE) return out
    from = page[page.length - 1]!.globalSeq
  }
}

/** Günlüğün ucu (son olayın globalSeq'i, boşsa 0); olayları tutmadan sayfalar. */
export async function logHead(fb: FoldBase): Promise<number> {
  for (let from = 0; ;) {
    const page = await fb.readAll({ fromGlobalSeq: from, limit: PAGE })
    if (page.length) from = page[page.length - 1]!.globalSeq
    if (page.length < PAGE) return from
  }
}

/** Bir stream'in bütün olayları, sürüm sırasıyla. */
export async function readStreamAll(fb: FoldBase, stream: string): Promise<StoredEvent[]> {
  const out: StoredEvent[] = []
  for (let from = 0; ;) {
    const page = await fb.readStream(stream, { fromVersion: from, limit: PAGE })
    for (const e of page) out.push(e)
    if (page.length < PAGE) return out
    from = page[page.length - 1]!.version
  }
}
