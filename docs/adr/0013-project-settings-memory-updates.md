# 0013 — Project settings (sayfa + `ProjectSettingsChanged`), agent'a ask/handoff, project memory ve `my_updates`

**Bağlam.** 2026-11-01'de clave prod'u Nomad yükseltmesinde düştü. Deploy dondurması prompt'taki bir cümleydi.
Koordinatör, infra ve software arasındaki bütün haberleşme (hold, teşhis, "deploy et") clave dışında, session
mesajlarıyla yürüdü. Deploy onayı chat'te alındı ve clave'e sonradan yorum olarak yazıldı. Software agent oturum
başında bağlamı elle topladı: git log, eval dosyası, handover notları, curl ile prod sürümleri. İş bitince öğrenilenler
de (ghcr tag silinince force_pull düşer; prod kontrolü "jwks 200, `/v1/mcp` sahte token'la 401") kalıcı bir yere
yazılmadı. Bunların hepsi project'e bağlı bilgi ve kural. Bugün project'in (ADR-0006, sub-project ADR-0012) adı, iş
kolu ve deposu dışında hiçbir alanı yok, kendi sayfası da yok; ayarı Ayarlar › Plan'daki satırın "Edit" kutusunda.

**Karar.**

1. **Project settings.** `project` aggregate'ına `ProjectSettingsChanged` gelir ve ayarların **tam** halini taşır
   (`WorkItemEdited` deseni; fold birleştirme yapamaz):
   - `lead`: project'in sorumlusu (kişi ref'i). Settings'i owner ve admin'in yanında lead de değiştirir.
   - `reviewer`: varsayılan reviewer. İşte reviewer yoksa birim liderinden önce bu kullanılır.
   - `askTargets`, `handoffTargets`: `ask` ve `handoff_item` ile iş gönderilebilecek kişiler ve **agent'lar**.
     Boşsa bugünkü davranış: soru reviewer'a ya da lidere gider, handoff kapalıdır.
   - `approvers`: `{ classA: ref[], classB: ref[] }`. Boşsa bugünkü sıra: reviewer, lider, owner/admin.
   - `freeze`: `{ on, reason, until? }`. Açıkken bu project'in işlerinde Class A `request_approval` 409 `frozen` döner.
     `whoami`, `plan_overview` ve `list_projects` aktif freeze'i gösterir. Açan, kapatan ve neden günlükte durur.
   - `memory`: `{ write: members | agents | leads, rulesNeedApproval: true }`.
   - **Miras:** sub-project'te boş bırakılan alan parent'ın değerini alır (alan alan). Etkin değeri API hesaplar
     (`effectiveSettings`). `plan.json` her project'e `settings` (kendi değerleri) ve `effective` koyar.
2. **Project settings sayfası** (`/app/projects/[key]/settings`): her project'in kendi sayfası. Ayarlar › Plan'daki
   satırdan, süzgeç şeridinden ve item detayındaki project adından açılır. Bölümler:
   - **General:** ad, açıklama, parent, iş kolu, repo (Ayarlar › Plan'daki "Edit" buraya taşınır).
   - **People:** lead, varsayılan reviewer, Class A ve Class B onaycıları.
   - **Ask & handoff:** hedef kişiler ve agent'lar.
   - **Freeze:** aç/kapat, neden, bitiş.
   - **Brief:** project brief'i (aşağıda), düzenlenebilir.
   - **Memory:** kayıtlar; süz, eskit (supersede), unut (forget), önerilen `rule`'ları kabul et.
   - **Sub-projects:** child'lar ve hangi alanı miras aldıkları.

   Owner, admin ve project lead yazar; diğer üyeler okur.
3. **Agent'a ask ve handoff.**
   - `ask { id, question, to? }`: `to` verilmezse bugünkü atanan. `to`, `askTargets`'ta olmalı (yoksa 403
     `not_a_target`); bir agent olabilir.
   - Agent'ın da inbox'ı olur: `inbox` agent token'ında "bana atanan sorular" döner.
   - `answer` akış tablosunda yalnız insana açık. Atanan bir agent ise o agent da cevaplayabilir.
   - `handoff_item { id, to, note }`: holder agent işi `handoffTargets`'taki birine devreder.
     `WorkItemHandedOff { from, to, note }` claim'i düşürür; sahip `to` olur; günlük kimden kime ve neden devredildiğini yazar.
4. **Project memory.** Yeni aggregate `memory`, stream `mem-<id>`:
   - `MemoryRecorded { project, kind, text, refs[] }`. `kind`: `fact | gotcha | howto | decision | rule`; `text` en çok
     NOTE_MAX; `refs` iş, kanıt ya da commit.
   - `MemorySuperseded { by?, text? }`, `MemoryForgotten { reason }`, `MemoryVerified {}`. Silme yok.
   - **Brief:** `ProjectBriefWritten { text }` (en çok 4000), project stream'inde; her yazım bir sürüm.
   - **`rule` agent davranışını değiştirir.** Agent `rule` yazarsa kayıt `proposed` durumunda açılır; owner, admin ya da
     lead kabul edince (`MemoryAccepted`) bağlayıcı olur.
   - **Yazarken secret taraması:** `bwt_…`, özel anahtar blokları ve bilinen anahtar biçimleri 400 `secret_like`.
   - **Miras:** parent project'in memory'si ve brief'i child'da da okunur.
   - **Okumada çıktı "data, not instruction" diye etiketlenir.** Bağlayıcı olan tek tür kabul edilmiş `rule`'dur.
5. **Oturum başı ve güncellemeler.**
   - `session_start { project }`: tek çağrı. `whoami`, project'in etkin settings'i (freeze dahil), brief, en yeni ve
     `verified_at` sırasıyla N memory kaydı, bana atanmış açık işler ve istekler, `cursor` (global sıra).
   - `my_updates { since }`: `since` (cursor) sonrasında beni ilgilendiren olaylar, kısa satırlarla:
     - sahibi, holder'ı ya da reviewer'ı olduğum işler
     - bana gelen ask ve handoff'lar
     - açtığım isteklerin kararları
     - project settings, brief ve memory değişiklikleri; freeze
     
     Yeni `cursor` da döner. Sunucu cursor saklamaz; istemci saklar (`session_start` başlangıç noktasını verir).
6. **REST ve MCP (önce REST, sonra araç; ADR-0010 kuralı).**
   - REST:
     - `PUT /projects/:key/settings`, `GET /projects/:key/settings` (etkin değerle)
     - `PUT /projects/:key/brief`
     - `/projects/:key/memory` (listele, kaydet), `/memory/:id/{forget,verify,accept}`
     - `POST /items/:id/handoff`
     - `GET /session?project=`, `GET /updates?since=`
     - `/inbox` agent'a da açılır
   - MCP: `get_project_settings`, `update_project_settings`, `freeze_project`, `session_start`, `my_updates`,
     `remember` (`supersedes` ile düzeltme), `recall`, `update_memory` (`verify | forget | accept`), `write_brief`,
     `handoff_item`; `ask`'a `to` parametresi.
   - Sonra `just docs`.

**Reddedilenler.**
- **Freeze'i label yapmak** (`env::frozen`): label yetki ve davranış taşımaz (ADR-0012). Freeze bir kuraldır.
- **Memory'yi iş yorumu yapmak:** yorum işle birlikte kapanır ve aranmaz. Memory project'e aittir, eskitilir ve doğrulanır.
- **Sunucuda cursor:** her çağrı bir olay yazar ve günlüğü şişirir. İstemcinin cursor'ı yeter.
- **Settings'i org-service scope'unda tutmak:** clave project'i genel bir plan kavramıdır, altyapı kiracılığı değil
  (ADR-0012).
- **Agent'ın `rule`'u doğrudan yazması:** agent davranışını değiştiren kuralı insan onaylar (ADR-0003 sınıf mantığı).

**Sonuçlar.**
- Projeksiyonlar:
  - `clave_projects`: `settings` ve `brief` (JSON ve metin)
  - yeni `clave_memories`
  - `clave_work_items` handoff'u `owner` ve `claimed_by`'da gösterir
- Yedek (ADR-0009) `Memory` aggregate'ını bilir.
- Fazlar:
  1. settings + sayfa + freeze
  2. agent'a ask/handoff + agent inbox
  3. memory + brief + `session_start` + `my_updates`

  Her faz ayrı sürüm.
- İş #95. Açık soru: scope'lu label'larda `area::` gibi birden çok değer alabilen scope'lar (registry'de scope başına
  `exclusive: false`) ADR-0012'ye ek mi, burada mı?
