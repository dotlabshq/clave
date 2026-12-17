# 0014 — Hedefe isteğe bağlı sahip birim, açıklama ve ölçü

**Bağlam.** Hedef (`goal-<fy>-<key>`) yalnız yıl, iş kolu ve başlık taşıyor (`GoalDefined`). Kimin sorumlu olduğu ve
neyle ölçüldüğü yazılamıyor; "30 ödeme yapan hesap" gibi bir hedef başlığa sıkışıyor, takım süzgeci hedefleri
ayıramıyor (#141).

**Karar.**

1. `GoalDefined`'a üç isteğe bağlı alan: `unit` (sahip birim anahtarı), `description` (≤ 500), `target` (ölçü,
   ≤ 140). Hepsi `''` varsayılanlı; eski olaylar değişmeden geçerli. `clave_goals` aynı adlı üç `text` kolonu alır.
   `unit` boş ya da arşivlenmemiş bir birim olmalı (API, `invalid_unit`); arşivlenen birim hedefte kalabilir.
2. `plan.json` `years[fy].goals[]` dolu olanları ekler: `unit`, `desc`, `target` (isteğe bağlı; `required` aynı).
   Prototip ve web bu alanlar yokken bugünkü gibi çizer.
3. Hedefe çeyrek ve project **eklenmez**: hedef yıllıktır, çeyrek işin üzerindedir ve harita çeyrek ilerlemesini
   işlerden gösterir; bir hedef birden çok project'e yayılır, bağlı project'ler işlerden türetilir.

**Sonuç.** Hedef sahibini ve ölçüsünü taşır; MCP `add_goal`/`update_goal`/`list_goals` ve Ayarlar › Plan aynı alanları
kullanır. İlerleme gösterimi ve elle ilerleme ayrı iş (#142).
