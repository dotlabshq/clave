# ROADMAP

Her milestone'un kabul kriteri makine ya da gözle doğrulanabilir olmalı. Sırayı bozma; M1
bitmeden M2'ye başlama.

## M0 — Taslak (bu repo) ✅
- Prototip tıklanabilir, 4 zoom seviyesi, işler görünümü, agent/onay/loop mock'ları.
- `data/plan.mock.json` şemaya uygun; `pnpm -F @clave/summarize run build:mock` çalışır.
- Kabul: `prototype/plan-map.html` tarayıcıda açılır; Inbox'ta onay ver → üst iş "çalışıyor"a döner.

## M1 — Olay günlüğü ve summarize (2–3 hafta)
- `packages/schema`: `events.ts` (zod), projeksiyonlar, policy'ler, escalation sınıfları.
- `apps/api`: boot'ta projeksiyonları foldbase'e register et; `POST /items`, `PATCH /items/:id`,
  `GET /plan.json`; auth `none` modunda.
- `tools/summarize`: foldbase'den oku, stale düğümleri Claude ile özetle, `SummaryWritten` yaz,
  `plan.json` üret. `--mock` modu korunur.
- Kabul: mock veriyi foldbase'e `seed` komutuyla yükle → summarize çalıştır → üretilen plan.json
  ile prototip açılır ve mock'la aynı görünür (özet metinleri hariç).

## M2 — Agent çalışma sözleşmesi (3 hafta)
Durum (2026-10-29): iş komutları (`POST/PUT /items`), agent kaydı ve iam agent token'ları, API'nin `bwt_` kabulü,
MCP (`/v1/mcp`), agent'ların yazdığı özetler ve projeler (ADR-0006) hazır. Claim, lease, heartbeat, finish ve review
(ADR-0007) hazır, kabulün ilk iki maddesi e2e'de (`claims.e2e.test.ts`). Onay sınıfları, SSE ve runner sırada.
- `Claimed` (expectedVersion yarışı), lease zamanlayıcı, `Progressed`, `Checkpoint`.
- Escalation: `ApprovalRequested` → Inbox → `Decided` → `Resumed`. SSE relay `/events` (main'de 2026-10-31, bildirim + plan.json tazeleme; DESIGN §8b).
- Runner: bir örnek agent (Hermes ya da basit script) `research` tipinde iş alıp bitirsin.
- Kabul: iki runner aynı işi claim etmeye çalışır, biri 409 alır. Onay reddedilince iş lead'e
  döner. Agent heartbeat kesilince lease düşer, iş `active`'e döner.

## M3 — Web (Next.js) ve kimlik (3–4 hafta)
- Prototip Next.js'e taşınır; token sistemi aynen; komut paleti, klavye, SSE ile canlı liste.
- OIDC ile giriş (auth-service); roller: member, lead, viewer (yatırımcı), service (agent).
- Loops sekmesi gerçek `LoopDefined/LoopRan` okur; schedule loop'lar çalışır.
- Kabul: yatırımcı hesabıyla girince yalnızca L0/L1 ve hedefler görünür; iş düzenlenemez.

## M4 — Analitik ve geçmiş (2 hafta)
- `/v1/events` → Parquet (saatlik), DuckDB: benzer iş (NEAREST), maliyet/çeyrek raporu,
  çeyrek başı snapshot karşılaştırması.
- Kabul: "Q4 başındaki plan vs şimdi" görünümü L0'da sapma rengiyle çıkar.

## M5 — Çok kiracılık ve dağıtım
- Kiracı = org (org-service); foldbase `user-jwt`. Redmine/Jira import aracı.
- Kabul: ikinci kiracı kendi verisini görür, birincininkini hiçbir endpoint'ten alamaz
  (foldbase conformance + kendi testimiz).

## Faturalama ve limitler
- Bu depoda yok. clave-api eklenti yükler (`APP_EXTENSIONS`, `apps/api/src/extensions.ts`): rotalar (`/x/<ad>`), menü,
  olaylar (`org.created`), işlemden önce ret (`register_agent`) ve org-service'in kabul çağrısı (`POST /admission`: davet,
  üye, rol, yeni org). Barındırılan servis faturalamayı böyle ekler; self-host sınırsızdır.

## Sonrası (fikir havuzu)
Bağımlılık okları (iş kolları arası), kapasite ölçümü (time entries), yatırımcı anlatısı
(çeyrek başına 1 sayfa), agent-marketplace (loop şablonları paylaşımı), Slack Asks.
