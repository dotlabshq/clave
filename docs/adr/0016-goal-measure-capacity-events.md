# 0016 — Sayısal hedef ölçümü, kapasite ve olay akışı

**Bağlam.** Liman tasarımı (#323, `docs/design/clave-redesign-2026-12-17.html`) üç şeyi gösteriyor ve üçü de sözleşmede
yok. (a) Hedefin ölçüsü serbest metin (`target`, ADR-0014): "30 ödeme yapan hesap" yazılıyor, şu an kaç olduğu
yazılamıyor; ilerleme biten iş oranından türüyor (`goal-progress.ts`), yani iş kapatmak hedefi "ilerletiyor". (b) Bir
projenin ya da agent'ın aynı anda kaç iş kaldırabileceği hiçbir yerde yok; System görünümü yük yerine yalnız sayı
yazabiliyor. (c) `journal[]` satırı yalnız göreli zaman taşıyor (`when: "2d ago"`); işler arası sıralı bir akış kurulamıyor.

**Karar.** Hepsi eklemeli ve isteğe bağlı; alan yokken prototip ve web bugünkü gibi çizer.

1. **Hedef ölçüsü.** `GoalDefined`'a isteğe bağlı `measure { unit (≤ 16), start (sayı, varsayılan 0), target (sayı) }`;
   `target ≠ start`, `target < start` azalan hedef demektir. `target` metni (ADR-0014) kalır: ölçünün okunur adı.
2. **Ölçüm.** Yeni olay `GoalMeasured { value (sayı), at (ms), note (≤ 200) }`, hedef akışında. Düzeltme yeni bir
   ölçümdür; silme yok. Sahip, yönetici, hedefin sahip biriminin lideri ve o birimin agent'ları yazar (Class C: istek
   açmaz). MCP `clave_measure_goal`; REST ve Ayarlar › Plan aynı komutu kullanır. `measure`'ı olmayan hedef ölçüm almaz
   (`goal_not_measurable`).
3. **İlerleme sırası** (`goalProgress`, tek yer): ölçüm varsa `(son − start) / (target − start)`, 0–100'e kırpılır;
   yoksa `GoalProgressReported`; o da yoksa bugünkü gibi işlerden. Ölçüsü olup ölçümü olmayan hedef 0 değil, işlerden
   türeyen değeri gösterir.
4. **plan.json hedef**: `goals[].measure { unit, start, target, value?, at?, series[] }`. `series` dönem başına son
   ölçümdür (`{ period, value, at }`, org takvimi, ADR-0005); harita çeyrek adalarını bundan çizer. Ham ölçümler ayrı bir
   uçtan okunur, plan.json'a girmez.
5. **Kapasite** = aynı anda yürüyen iş sayısı ("slot"), tam sayı ≥ 1 ya da `null` (belirtilmemiş).
   Project: `ProjectSettingsChanged.capacity`; sub-project miras **almaz**, üst project'in yükü alt project'lerin işlerini
   sayar (ADR-0012 rollup). Agent: yeni olay `AgentCapacitySet { capacity, by, at }` (kayıt olayı yeniden yazılmaz).
6. **Yük** API'de hesaplanır (`load.ts`, saf): `used` = içinde bulunulan dönemde `active` olup insan beklemeyen işler
   (panodaki "In progress" + "Running"). plan.json: `projects[].load { used, capacity }`, `agents{}.load { used,
   capacity }`; kapasite `null` ise `load` yazılmaz. Agent yükü bütün project'lerdeki işlerini sayar. Eşikler gösterimdir:
   < %70, %70–89, ≥ %90.
7. **Kapasite sınır değildir.** Claim, atama ve durum geçişi kapasiteye bakmaz; `allowed` değişmez. Aşım yalnız görünür.
8. **Olay akışı.** `journal[]` ve `evidenceItems[]` satırlarına `at` (ISO 8601; `recordedAt`, ADR-0009). Yeni kök alan
   `events[] { at, item, no?, who, what, project?, by? }`: son 7 günün iş olayları, yeniden eskiye, en çok 100 satır;
   metin `journalLine` ile aynı, görünürlük ADR-0015 madde 7 ile aynı süzgeçten geçer. Okumada türetilir; yeni tablo yok.

**Reddedilenler.** *Hedefe dönem başına plan değeri* (makette var): bir alan daha doldurtur; beklenen çizgi `start` ile
`target` arasında doğrusal çizilir, yetmezse sonra eklenir. *Ölçümü işe yazmak*: ölçüm hedefin gerçeğidir, bir iş
kapanınca değişmez. *`GoalProgressReported`'ı ölçüme çevirmek*: yüzde ile değer ayrı şeyler; eski olay geçerli kalır.
*Kapasiteyi saat ya da puanla ölçmek*: işte tahmin alanı yok, kimse doldurmaz; slot sayılabilir. *Kapasiteyle claim'i
durdurmak*: yanlış girilmiş bir sayı işi kilitler; önce görünür olsun (ayrı karar). *Ayrı `/events` ucu ya da SSE*: panel
zaten plan.json'u yeniliyor; akış uzarsa sonra. *Göreli zamanı (`2d ago`) ayrıştırıp sıralamak*: gösterim metnine bağlanır.

**Sonuçlar.** `plan.schema.json` dört yerde büyür (goal `measure`, project/agent `load`, satırlarda `at`, kök `events`);
`required` değişmez, eski plan.json geçerli kalır. Sırayla: şema ve olaylar, API (`goal-progress.ts`, `load.ts`,
`plan.ts`), MCP ve REST (`just docs`), prototip, mock veri. Panel: System proje ve agent yükünü ve olay akışını, pano
rıhtım ışığını, harita hedef adasını bu alanlardan çizer. Yedek (ADR-0009) iki yeni olayı kendiliğinden taşır. Ölçüm
girilmezse hiçbir şey değişmez; ilk kullanım dotlabs'in kendi hedefleri.
