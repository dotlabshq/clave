# 0009 — Org yedeği olay dizisidir; geri yükleme yalnız boş org'a, olayları aynı sırayla ekler

**Bağlam.** 2026-10-30'da prod yeni bir veritabanıyla sıfırlandı; dotlabs'ın planı elle, MCP üzerinden
alınmış bir dökümden (bir org'un 2026-10-30 tarihli dökümü) yeniden açıldı. O döküm projeksiyon
biçiminde (kurulum, işler, özetler): iş günlüğü, run'lar ve kimin ne zaman ne yaptığı yok, her yeni alan için
elle eşleme gerekiyor. Ayarlar'da "yedek al / geri yükle" isteniyor: org'un tamamı (takvim, iş kolu, birim,
proje, hedef, işler + günlük + run, özetler) tek dosyada inip boş bir org'a geri dönebilmeli. Doğruluk kaynağı
olay günlüğü (ADR-0001); read model'ler yeniden kurulabilir.

**Karar.**
- **Yedek = org tenant'ının olay günlüğü.** `readAll` ile global sırada, sayfa sayfa (LIMIT 10 000) okunur; her
  olay `StoredEvent` olarak olduğu gibi yazılır. Dosya:
  `{format: "clave-backup", version: 1, org: {id, slug, name}, takenAt, takenBy, lastSeq, events: [...]}`.
  Read model'ler dosyada yok: geri yüklemede fold'lar onları zaten kurar. Fold'lar zamanı olay payload'ından
  alır (`at`, `leaseUntil`, `dueAt`), `recordedAt`'ten değil; read model aynı çıkar.
- **Kapsam clave'in kendi olayları.** Kişiler, üyelikler, roller (org-service) ve API token'ları (iam) yedeğe
  girmez: onlar baseworks'ün, orada yeniden kurulur ya da davet edilir. Olaylardaki `actor` kimlikleri
  olduğu gibi kalır; başka kurulumda adı çözülmeyebilir (günlük ham id gösterir).
- **Geri yükleme yalnız boş org'a.** Hedef tenant'ta tek olay bile varsa `409 org_not_empty`. Org açılınca
  takvim olayı yazıldığından (`POST /orgs` → `ensureFiscalYear`) geri yükleme **olaysız** açılmış org'a yapılır:
  `POST /orgs`'a `empty: true` eklenir (takvim yazılmaz, `sample` ile birlikte verilmez). Web'de yeni org formu
  isteğe bağlı bir yedek dosyası alır: dosya varsa org `empty: true` ile açılır ve hemen geri yüklenir.
- **Önce doğrula, sonra yaz.** Dosya baştan kontrol edilir: `format`/`version`, olayların türü bilinen
  katalogda, payload şeması geçerli, her stream'de `version` 1'den kesintisiz, `globalSeq` artan, olay id'leri
  tekil. Hata varsa hiçbir şey yazılmadan `400 invalid_backup` ve ilk hatanın yeri döner.
- **Aynı sırayla, yeni olay id'leriyle.** Olaylar global sırayla eklenir; ardışık aynı stream'li olaylar tek
  `append`'te, `expectedVersion` dosyadaki sürümden. Stream id'leri, `actor` ve payload korunur. Olay `id`'si
  foldbase'te tenant'lar arasında tekil (`events.id UNIQUE`): kaynak org aynı foldbase'te dururken aynı id
  çakışır. Her olaya yeni UUIDv7 verilir; `causationId`/`correlationId` bir olay id'sine işaret ediyorsa yeni
  karşılığına çevrilir. `recordedAt` foldbase'te verilemez. Orijinaller metadata'ya yazılır:
  `metadata.recordedAt` (zincirleme geri yüklemede ilki korunur) ve `metadata.restoredFrom = {org, id, seq}`.
  Günlük (`plan.ts`) zamanı `metadata.recordedAt ?? recordedAt`'ten okur.
- **Sıra numaraları yeniden eşlenir.** Yeni tenant'ta `globalSeq` farklıdır; özet düğümlerinin `inputs_seq`'i
  eski numarayı taşır ve bayatlık kararı bozulur. Ekleme sırasında eski→yeni seq tablosu tutulur;
  `SummaryWritten` ve `SnapshotTaken` payload'larındaki `inputs_seq` yazılmadan önce yeni karşılığına
  (eşit ya da küçük en büyük eski seq'in yenisine) çevrilir. Bu, olayın değiştirildiği tek yer.
- **Yarım kalırsa.** Bir `append` hata verirse (ağ, 409) işlem durur ve kaçıncı olayda kaldığını döner. Org
  yarım dolu kalır; tekrar denemek için yeni boş org açılır (tenant silinmez, ADR-0008 ruhu). Doğrulama
  önden yapıldığı için beklenen hata yalnız altyapı hatasıdır.
- **Lease'ler.** Yedekte `claimed`/`running` iş varsa `lease_until` geçmiştir; zamanlayıcı ilk turda
  `WorkItemLeaseExpired` yazar, iş insana düşer. Ayrı işlem yok.
- **Yetki.** Yedek ve geri yükleme yalnız sahip/yönetici. Agent token'ıyla değil (bwt_ agent'ı yedek
  indirmez).
- **Yüzeyler.** REST: `GET /backup` (dosya, `content-disposition: attachment`), `POST /restore` (gövde dosya).
  MCP: `export_org` (dosyayı döner) ve `import_org {backup}` (MCP'yi kullanan org'un boş olması gerekir);
  REST'i çağırır. Web: Ayarlar → Org'da "Yedeği indir", yeni org formunda "Yedekten geri yükle".

**Reddedilenler.**
- *Projeksiyon dökümü* (elle alınan dosyanın biçimi): okunması kolay ama günlük, run'lar ve zamanlar kaybolur;
  geri yükleme her kaydı yeni olaya çevirmek zorunda ve her yeni alanda bozulur.
- *Dolu org'a birleştirme*: anahtar çakışmaları (birim, hedef, iş id'si) ve stream sürümleri birleşmez;
  ihtiyaç "boş org'a geri dön".
- *foldbase'te tenant kopyalama*: foldbase'te böyle bir uç yok ve foldbase kodu bu depodan değişmez; ayrıca
  org-service/iam ile tutarlılık yine API katmanında çözülmeliydi.

**Sonuçlar.** Yedek kayıpsız ve şemaya bağlı değil: yeni olay türleri ek kod istemez, yalnız doğrulama
kataloğu güncel olmalı. Dosya büyüklüğü olay sayısıyla büyür (dotlabs bugün birkaç bin olay, < 5 MB).
O eski döküm bu biçimde değil; onu okumak ayrı bir dönüştürücü işi.
