# 0001 — Doğruluk kaynağı foldbase olay günlüğü

**Bağlam.** Plan ağacı + agent görevleri için kayıt sistemi gerekiyordu. Dört aday değerlendirildi.

**Karar.** foldbase (append-only log, fold kuralları, policy-gated query, SSE). Her değişiklik olay;
read model'ler disposable. Lite'ta SQLite, SaaS'ta Postgres.

**Reddedilenler.**
- *Redmine arkada*: hızlı başlangıç için cazipti (issue/version/tracker bire bir), ama webhook yok,
  toplu API yok, özet/agent kavramları için custom field ve plugin gerekiyordu; ayrıca ikinci bir
  doğruluk kaynağı (sidecar) doğuruyordu. İleride import aracı olarak dönebilir.
- *Postgres doğrudan*: OLTP için doğru ama journal, claim (`SKIP LOCKED`), LISTEN/NOTIFY, RLS,
  rebuild'i tek tek yazmak gerekiyordu; foldbase bunların hepsini tek binary'de veriyor.
- *DuckDB çekirdek*: tek yazıcı modeli, satır bazlı sık update maliyeti, dürtme mekanizması yokluğu.
  Analitik katman olarak kalıyor (M4).

**Sonuçlar.** Domain mantığı API'de (ADR-0004). `asOf` rebuild ve liste bağlama foldbase'e istek olarak
yazıldı (DESIGN §9). Lease süresi dolması API zamanlayıcısıyla.
