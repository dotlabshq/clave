# prototype

`plan-map.html`: tek dosya, bağımlılıksız; veriyi yanındaki `plan.json`'dan fetch eder. UI'ın canlı spesifikasyonu (ADR-0002).
Kurgusal bir şirketin (Northwind Cloud) verisiyle doludur; gerçek plan değildir.

- Harita: L0 yıl ızgarası → L1 birim kartları → L2 iş listesi → L3 form.
- Pano: salt okunur kanban (Planlandı · Devam ediyor · Bekliyor · Bitti). İşler filtrelerini kullanır; varsayılan kapsam aktif dönem, "tümü" ile bütün dönemler. "Bekliyor" kolonu durumdan değil, açık onay ya da agent review/onay beklemesinden türetilir; iptaller varsayılan gizli. Sürükle-bırak M2 komutlarıyla gelecek.
- İşler: Linear tarzı liste; Inbox (onay & review), Triage, takımlar, agentlar, hedefler, Loops.
- Klavye: `⌘K` palet, `j/k`, `Enter`, `Esc`, `s` durum, `g h`/`g p`/`g i`, `+`/`-` zoom.

Mock verinin tek kaynağı `data/plan.mock.json`. `just mock` onu summarize'dan geçirip
`prototype/plan.json`'ı üretir; mock'u değiştirdikten sonra yeniden çalıştırın. Sayfa `fetch`
kullandığı için `file://` ile açılmaz: `just proto`.
