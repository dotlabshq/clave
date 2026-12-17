# 0012 — Sub-project (project `parent`, derinlik 2) ve scoped label (`scope::value`, scope başına tek)

**Bağlam.** Project (ADR-0006) düz bir liste; dotlabs'ta 14 project var ve bazıları doğal olarak iç içe: `foldbase` ve
`doubletap` baseworks'ün içinde (`projects/baseworks-ts/...`), baseworks'ün kendisi auth, org, iam, billing gibi parçalardan
oluşuyor. "baseworks'teki tüm işler" sorusu bugün tek filtreyle sorulamıyor. Öte yandan bir işi kesişen eksenlerde
sınıflandırmanın yolu yok: tür (bug, feature, incident), alan (billing, auth), ortam (prod), müşteri. ADR-0006 "etiket listesi
(çoka çok)" seçeneğini project'in yerine koymayı reddetti, çünkü işin sahibi olan project belirsizleşir ve sayımlar çift sayar.
Bu ADR ikisini ayrı işler için birlikte getirir.

clave project'i genel bir plan kavramıdır (ürün, depo, kitap yazmak); baseworks org-service'in `org → workspace → project → env`
scope tree'siyle aynı şey değildir ve ona eşlenmez.

**Karar.**

1. **Sub-project.** `ProjectDefined`'a `parent: string | null` (varsayılan null; eski olaylar geçerli). Kurallar API'de
   (`setup.ts`), fold yalnız yazar:
   - Derinlik 2: `parent` arşivlenmemiş, kendisi top-level bir project olmalı; sub-project'i olan project parent alamaz;
     kendine parent olamaz. `invalid_parent` 400.
   - Key değişmez ve org içinde tekil kalır (`foldbase`); görünen yol `baseworks/foldbase`. Mevcut iş referansları bozulmaz.
   - Arşiv: arşivlenmemiş sub-project'i olan project arşivlenemez (`has_dependents` 409).
   - L0 ve özet: hedefsiz işin iş kolu project'inden, project'in `line`'ı yoksa parent'ınkinden.
   - Filtre: `list_items { project: "baseworks" }` ve web süzgeci sub-project'leri de kapsar.
   - İleride project settings, brief ve memory parent'tan miras alır (ayrı ADR). Yetki bu ADR'nin konusu değil.
2. **Scoped label.** Yeni aggregate `label`, stream `lbl-<key>`: `LabelDefined { key, color, description }`, `LabelArchived`,
   `LabelRestored`; projeksiyon `clave_labels`.
   - Key küçük harf, `[a-z0-9-]` parçalar `::` ile: `kind::bug`, `area::billing`, `team::infra::oncall`. Scope son `::`'dan
     öncesi (`kind`, `team::infra`); `::` yoksa scope yok.
   - **Scope başına tek label** (GitLab kuralı): işe `kind::incident` eklenince `kind::bug` düşer. Scope'suz label'lar
     birbirini düşürmez.
   - Label önce registry'de tanımlanır; tanımsız label 400 `unknown_label` (yazım hatası korunur). Tanımlayan: owner, admin,
     agent (agent planı da yönetir, ADR-0010).
   - İş: `WorkItemLabelsSet { labels: string[] }` işin **tam** label kümesini taşır; API `add`/`remove`'u ve scope kuralını
     uygular, fold upsert eder (`labels` JSON text kolon). `WorkItemCreated`'a `labels` (varsayılan `[]`).
   - Arşivli label yeni işe konamaz; zaten taşıyan işte kalır.
   - Label **hiçbir zaman yetki taşımaz**; yalnız filtre, rapor ve routing için.
3. **Sözleşme (eklemeli).** `plan.json`: `projects[].parent`, üstte `labels: [{id, color, description, archived?}]`, işte
   `labels: string[]`. Mevcut alanlar değişmez; prototip ve web kırılmaz.
4. **REST ve MCP.** `/setup/projects` `parent` alır; `/setup/labels` (ekle, düzenle, arşivle, geri al);
   `PUT /items/:id/labels { add, remove }`; `/items` ve `/items/batch` `labels` alır; `GET /items?label=` tam key ya da
   `scope::*`. MCP: `add_project`/`update_project` `parent`; `list_labels`, `define_label`, `label_item`; `create_item(s)`
   `labels`; `list_items` `label`; `list_projects` `parent`. Önce REST, sonra araç; `just docs`.

**Reddedilenler.**
- **Label ile project'in yerini almak** (`project::dotlabs::foldbase`): exclusivity zaten "işin tek project'i" demek, yani
  path biçimli bir project alanı; settings, memory, repo ve arşiv bir label'a bağlanmaz; label yazabilen herkes işi başka
  "project"e taşır.
- **Sınırsız derinlik:** filtre, özet ve UI karmaşıklaşır; ihtiyaç bugün iki seviye.
- **Key'i path yapmak** (`baseworks/foldbase`): parent değişince key değişir, mevcut iş referansları kırılır.
- **Serbest label (registry'siz):** yazım hatası (`kind::bgu`) sessizce yeni label olur, filtre ve raporlar dağılır.
- **Add/remove olayları:** fold küme farkı hesaplayamaz (ADR-0004); tam küme olayı `WorkItemEdited` desenidir.
- **org-service scope tree'sine eşlemek:** clave project'i altyapı kiracılığı değil, genel bir plan kavramı.

**Sonuçlar.**
- Projeksiyonlar: `clave_projects.parent`, yeni `clave_labels`, `clave_work_items.labels`; hepsi rebuild'le gelir.
- Web: Ayarlar › Plan › Projects'te parent seçimi, Labels bölümü; kartlarda ve L3'te label chip'leri; süzgeç şeridinde
  project ağacı ve label süzgeci.
- İş #91 (sub-project) ve #92 (scoped label). Project settings, ask/handoff hedefleri ve project memory ayrı ADR.
