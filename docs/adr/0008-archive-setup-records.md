# 0008 — Kurulum kayıtları silinmez, arşivlenir; açık işi olan birim arşivlenirken işler taşınır

**Bağlam.** Ayarlar'da iş kolu, birim, proje ve hedef eklenip düzenlenebiliyor ama kaldırılamıyor
(`setup.ts`: "Silme şimdilik yok"). dotlabs'ta birimler iki ayrıntı düzeyinde karıştı: `Yazılım` ile
`clave web`/`clave API`/`clave platform`, `Altyapı` ile `clave platform` örtüşüyor; yanlış açılan bir kaydı geri
almanın yolu yok. Olay günlüğü doğruluk kaynağı (ADR-0001): olay silinmez. Kayıtların anahtarları işlere,
hedeflere ve özet düğümlerine referans (`unit`, `goal`, `project`, `line`); işin birimi bugün değiştirilemez
(`WorkItemEdited` birimi taşımaz). Bitmiş ve iptal işler geçmiş çeyreklerde görünmeye devam etmeli.

**Karar.**
- **Silme yok, arşiv var.** Her kurulum aggregate'ına iki olay: `UnitArchived {reason?}` / `UnitRestored {}`,
  aynısı `Line`, `Project`, `Goal` için. Fold `archived_at`'i yazar ya da boşaltır (`upsert`). Ayrı olay,
  çünkü "düzenle" `*Defined`'ı formdaki değerlerle yeniden yazar; arşiv bayrağı orada olsaydı eski bir form
  kaydı geri açardı. Yalnız sahip/yönetici (kurulumun geri kalanı gibi).
- **Engeller (409, sayılarla).** Açık iş = `planlandı` ya da `devam`.
  - Birim: açık işi varsa arşivlenmez, **`moveTo` verilmedikçe**. `moveTo` (arşivde olmayan birim) verilirse
    açık işler önce yeni olay `WorkItemUnitChanged {unit, reason: 'unit_archived'}` ile taşınır, sonra birim
    arşivlenir. Kapalı işler eski birimde kalır.
  - İş kolu: arşivde olmayan hedefi ya da projesi varsa arşivlenmez (önce onlar).
  - Proje, hedef: açık işi varsa arşivlenmez. İşler `update_item` ile başka hedefe/projeye bağlanır ya da
    bağı kaldırılır; toplu taşıma bu ADR'de yok.
- **Referanslar kırılmaz.** Arşivdeki kayıt `plan.json`'da kalır, `archived: true` ile (eklemeli alan,
  sözleşme bozulmaz). Kapalı işler adını göstermeye devam eder.
- **Görünürlük.** Arşivdeki kayıt seçicilerden (birim, hedef, proje, iş kolu), L0 satırlarından, L1
  kartlarından, yıl hedefleri panelinden ve İşler kenar çubuğundan kalkar. Ayarlar'da her bölümün altında
  kapalı "Arşiv (N)" listesinde durur; oradan **geri al**. O çeyrekte görünen (kapalı) işi olan arşivli birim L1'de
  soluk kart olarak kalır, yeni iş eklenmez.
- **Yazma kuralı.** Yeni iş ya da düzenleme arşivdeki bir birime, hedefe, projeye bağlanamaz
  (`invalid_*`). İstisna: düzenlemede işin zaten taşıdığı değer değişmiyorsa kabul edilir; yoksa arşivli
  hedefi olan kapalı bir işin kanıtı bile düzenlenemezdi.
- **Anahtarlar.** Arşivdeki anahtar dolu sayılır: aynı adla yeni kayıt `veri-2` alır. Ayarlar'ın Arşiv listesi
  bunu söyler; aynı kayıt için geri al.
- **Özetler.** `list_stale_summaries` arşivli iş kolu ve birimin düğümlerini dönmez; yazılmış özetler kalır.
- REST: `POST /setup/{units,lines,projects}/:key/{archive,restore}`, `POST /setup/goals/:fy/:key/{archive,restore}`;
  birim arşivinde gövde `{moveTo?}`. MCP: `archive_setup {kind, key, fy?, move_to?}`, `restore_setup`; REST'i çağırır.

**Reddedilenler.**
- Gerçek silme (fold `delete`): read model satırı gider, kapalı işlerin `unit`/`goal`'ü boşa düşer; geçmiş
  çeyrekler kırılır, rebuild'de yine aynı sonuç.
- Hiç referansı olmayan kayda gerçek silme, gerisine arşiv: iki yol, iki UI; "referansı yok" kararı yarışa
  açık. Referanssız kaydın arşivi kullanıcı için silmeyle aynı görünür.
- Arşiv bayrağını `*Defined` payload'ına koymak: eski formla düzenleme arşivi geri açar (yukarıda).
- Arşivde açık işleri otomatik iptal etmek: iş kaybı; insan kararı olmadan durum değişmemeli.
- Birim arşivini açık işte her zaman engellemek: işin birimi değişmediği için engel kalıcı olur; dotlabs'taki
  örtüşen birimler (`clave web` 3, `Yazılım` 15 açık iş, 2026-10-30) hiç temizlenemez.

**Sonuçlar.**
- Şema: dört aggregate'a `*Archived`/`*Restored`, `WorkItem`'a `WorkItemUnitChanged`; projeksiyonlara
  `archived_at`; `clave_work_items.unit` `WorkItemUnitChanged`'le güncellenir. DESIGN olay tablosu güncellenir.
- `readSetup` arşivlileri işaretli döner; doğrulamalar (`items.ts`, `setup.ts`) arşivlileri yok sayar.
- Taşınan iş iki birimin de L1 özetini stale yapar.
- Web: Ayarlar'da her satıra "Arşivle", bölüm altında "Arşiv (N)" ve "Geri al"; birim arşivinde açık iş varsa
  hedef birim seçimi. Harita ve İşler arşivlileri gizler.
- Sıra: şema + REST + e2e → MCP → web (prototip önce, AGENTS.md).
