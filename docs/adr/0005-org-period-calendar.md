# 0005 — Dönemler org takviminden gelir; iş `period` + isteğe bağlı `dueAt` taşır

**Bağlam.** Model `year` + `q: Q1–Q4` sabit enum'u üzerine kuruluydu; prototip ve summarize
"bugünün çeyreği"ni `ay / 3` ile hesaplıyordu. Firmalar farklı dönemler kullanır: Nisan'da başlayan
mali yıl, yarıyıl, 4-4-5 haftalık takvim, ürün döngüleri. Olaylar değişmez; ilk gerçek veri
girmeden modeli düzeltmek bugün ucuz, sonra taşıma (upcast/yeniden yazma) gerektirir.

**Karar.**
- Dönemler **org genelinde tek bir takvimden** gelir (tenant = org; birim bazında takvim yok).
- Takvim **tamamen özel dönem listesidir**: her mali yıl için sıralı dönemler, her biri
  `{key, label, start, end}` (mutlak tarih, `end` dahil değil). Bir yıl tanımlı değilse
  **varsayılan**: takvim yılı, `Q1`–`Q4`. Bugünkü davranış aynen korunur.
- Takvim `calendar` aggregate'ında olaydır (`FiscalYearDefined`), mali yıl başına bir stream
  (`cal-<fy>`); değişiklik yeni olaydır, geçmişi foldbase tutar.
- İş `period` taşır: `"<fy>/<key>"` (ör. `2026/Q3`). Ayrıca `fiscalYear` (API hesaplar; fold
  string ayıramaz) ve isteğe bağlı `dueAt` (epoch ms). Zod'da enum yok; API yazarken dönemin
  takvimde var olduğunu doğrular.
- "Bugünün dönemi" ve L0 sütunları takvimden hesaplanır; `ay / 3` kalkar.
- Düğüm yolları: `year/<y>/q/<q>` yerine `fy/<fy>/p/<key>`.

**Reddedilenler.**
- Sabit `Q1–Q4` enum: mali yılı kaymış ya da çeyrek kullanmayan firmayı taşıyamaz.
- Yalnız `dueAt`, dönem okurken türetilir: "bu hedef Q3'ün işi" gibi tarihsiz plan niyetini
  ifade edemez; plan önce dönemle kurulur, tarih sonra gelir.
- Dönemi yalnız yazarken hesaplayıp etiket olarak saklamak, takvimi kaydetmemek: hangi
  dönemlerin var olduğu ve sırası bilinmez, doğrulama yapılamaz.
- Birim bazında takvim: L0'da birimler aynı ızgarada karşılaştırılamaz.

**Sonuçlar.**
- Yılı tanımlı olan bir takvimi değiştirmek bir **taşıma** işlemidir: API eski anahtarı yeniye
  eşleyen bir harita ister, etkilenen işlere `WorkItemPeriodChanged` yazar; eşlenmemiş dönemde iş
  kalırsa değişikliği reddeder. Takvim geçmişi foldbase'te, işlerin dönem geçmişi kendi stream'inde.
- `plan.schema.json` sözleşmesi değişir (AGENTS.md kural 6): `quarters` yerine yılın `periods`
  listesi (sıralı). Prototip, web ve summarize buna göre güncellenir; UI varsayılan takvimle
  bugünkü gibi dört sütun gösterir. Bu iş ayrı adımdır; bu ADR veri modelini bağlar.
- `dueAt` varsa API dönemle çelişkiyi uyarı olarak üretebilir (dueAt dönem dışında).
