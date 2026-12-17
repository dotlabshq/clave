# 0002 — Semantik zoom; iç düğümleri AI yazar

**Bağlam.** Yönetici/yatırımcı 30 saniyede yıl resmini, çalışan tek işi düzenlemek istiyor.

**Karar.** Tek ağaç, dört zoom seviyesi (yıl, çeyrek, birim, iş). Yaprakları insan ve agent yazar;
L0/L1 metinleri yalnızca `tools/summarize` üretir (`SummaryWritten`). Stale bayrağı olay
sırasından türetilir. İşler görünümü Linear tarzı (klavye, komut paleti, inbox) ve aynı veriyi gösterir.

**Reddedilenler.** Klasik roadmap aracı (üst katman elle yazılır, bayatlar). Ayrı yatırımcı
dashboard'u (aynı ağacın farklı başlangıç derinliği yeterli).

**Sonuçlar.** `plan.json` sözleşme. Prototip canlı spesifikasyon (M3'e kadar). Özet üretimi loop.
