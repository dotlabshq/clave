# 0010 — İnsan ve agent aynı iş akışında: tek geçiş tablosu, lease'siz bekleme, işin üstünde konuşma, kimlik referansları

**Bağlam.** clave'yi iki gün boyunca bir insan (operatör), bir koordinatör agent ve üç çalışan oturum birlikte
kullandı (2026-10-30/31). Agent tarafı çalışıyor (ADR-0007: claim, lease, finish, review); insan tarafı yok: web'deki
Review ve Onayla düğmeleri yalnız sayfayı değiştiriyor, `/approvals` 501, haritadaki durum seçicisi API'ye bağlı değil.
Daha derin sorun şu: *kim, hangi durumdan, neyi yapabilir* sorusunun tek sahibi yok. `state-machine.ts` geçişleri bilir
ama kimi bilmez; `domain/claim.ts` kimi bilir ama yalnız claim için; route'lar `EDITORS`/`WRITERS` kümeleriyle kendi
kurallarını koyar; web motoru hiçbirine bakmaz. Her yeni akış (pano sürükle-bırak dahil) aynı yere düşer.

İki rolün de yaşadığı sorunlar: onay clave dışında (sohbette) veriliyor ve kaydı yok; onay beklerken lease dolmasın diye
`report_progress("onay bekliyor")` hilesi; `note`/`evidence` 300 karakter ve yapısız; günlükte ham iam id, lider ad metni;
agent insana soru soramıyor; işler arası bağ yok, `claimable` ön koşulu bitmemiş işi veriyor; kısa numara (`#1003`)
listedeki sıradan türüyor, kalıcı değil, MCP tanımıyor; aynı agent adıyla üç oturum yazıyor, hangisi belli değil;
`create_item` bilinmeyen sahibi kabul ediyor; koordinatörün "kim neyi tutuyor, ne insanı bekliyor" sorgusu yok.

Redmine'ın modeli (rol × tracker × durum → geçiş matrisi; düz izin listesi; author/assignee sözde rolleri; alan
izinleri) ilham: kuralın tek tabloda durması ve UI'ın o tablodan üretilmesi. Redmine'ın org başına yapılandırılabilir
akışı ve özel rolleri değil: clave görüşlü kalır, roller baseworks'ün.

**Karar.**

1. **Tek akış durumu, tek geçiş tablosu.** İşin akış durumu türetilir: `flow = agent_state ?? status` →
   `planned | active | claimed | running | waiting_approval | waiting_input | review | done | cancelled | failed`.
   `apps/api/src/domain/workflow.ts` saf bir tablodur: `geçiş · nereden · kim`. "Kim" org rolleri (`owner admin
   member viewer`) **artı** ilişkisel roller (`owner_of` işin sahibi, `reviewer`, `lead` birim lideri, `holder` claim'i
   tutan agent) **artı** tür (`human`, `agent`). `can(ctx, item, transition)` tek bekçi; `state-machine.ts` etki
   (hangi olaylar) olarak kalır. Bütün komut uçları (`PUT /items`, claim, progress, finish, review, istekler) önce
   `can`, sonra makine. `plan.json` her işe `allowed: [...]` koyar; web ve MCP düğmeleri yalnız bundan çizilir, motor
   kendi kurallarını siler. Geçiş olmayan izinler (`items.create`, `setup.edit`, `backup.read`, `people.manage`) düz
   bir manifestle boot'ta PDP'ye kaydedilir (`registerApp`); karar aynı manifestten yerelde verilir (rol zaten elde).
   `claim.ts`'teki `planClaim/requireHolder/requireReview` tabloya erir.

   ```
   activate          planned                 owner/admin/member, agent, owner_of   (agent planı da yönetir, ADR-0003)
   cancel            planned|active          owner/admin, agent, owner_of, lead
   close             active                  owner/admin, owner_of, lead          (insan işi; agent işi review'dan kapanır)
   reopen            done|cancelled          owner/admin
   claim             planned|active          agent (sahipsiz ya da kendine atanmış)
   progress          claimed|running         holder
   request_approval  running                 holder        (Class C → geçiş yok, agent devam eder)
   ask               running                 holder
   decide|answer     waiting_approval|_input reviewer, lead, owner/admin · yalnız human
   finish            running                 holder
   review            review                  reviewer, lead, owner/admin · yalnız human
   ```

2. **İnsana geçen durumlar lease'siz.** `waiting_approval`, `waiting_input`, `review`'da lease işlemez, iş düşmez,
   claim korunur; agent `waiting_*`'da `progress` notu (`WorkItemProgressNoted`, lease'e dokunmaz) ve kanıt yazar, bitiremez
   (`review`'da `progress` 409 `waiting`; #64, 2026-10-31 — ilk sürümde `progress` beklerken de reddediliyordu). İnsan yanıtı `WorkItemResumed {leaseUntil}`
   ile agent'ı sürdürür: lease yanıt anından yeniden başlar. Reddedilen onay işi lidere döndürür (`ReturnedToHuman`,
   ROADMAP M2 kabulü); geri gönderilen review ADR-0007'deki gibi claim'i düşürür.

3. **İstek: onay ve soru tek aggregate, yapılı teklifle.** `Approval` aggregate'ı kalır (olay adları prod günlüğünde);
   `ApprovalOpened`'a `kind: approval|question` (varsayılan `approval`) ve `proposal` gelir:
   `{ action, summary, plan[], files[], risks[], needs[], options[] }` — agent sohbete yazdığı özeti buraya yazar.
   `ApprovalDecided`'a `answer` (soru için metin) eklenir; `by` her zaman `user:<id>`. Sınıf `classify(action,
   confidence)` ile API'de belirlenir: C ise istek açılmaz ve agent devam eder; A/B açılır. Karar vermeye yetkili
   kişi ilişkisel: işin reviewer'ı, yoksa birim lideri; owner/admin her zaman. Agent 403. Class A eylemler
   (`prod_config`, `publish_external`, …) için agent'ın onay istemesi **sözleşmedir**: API agent'ın clave dışında ne
   yaptığını göremez; yaptığı şey Inbox'ta görünür ve kararı kayda girer, kuralın kendisi prompt'tan `escalation.ts`'e
   taşınır (`CLASS_A_ACTIONS` + agent araç açıklamaları).

4. **İşin üstünde konuşma, yapılı kanıt, oturum etiketi.** `WorkItemCommented {text, via?}` insan ve agent için;
   günlükte görünür, sohbette dönen "neden böyle" işin üstünde kalır. `WorkItemEvidenceAdded {kind: commit|pr|url|
   test|session, ref, repo?, note?}` çoklu (en çok 20); `finish` bunları da alır, `evidence` metni kısa not olarak
   kalır. `via` (oturum ya da repo etiketi, serbest metin ≤ 60) claim, progress, comment ve finish olaylarına
   isteğe bağlı girer; günlük "agent:software · clave.one" gösterir.

5. **Bağlar, kalıcı numara, toplu açma.** Bağ ayrı aggregate: `lnk-<from>-<to>-<rel>` stream'ine `LinkMade {from,
   to, rel: blocks|part_of|relates}` / `LinkRemoved`; `clave_links` projeksiyonu. `claimable`, `blocks`'u bitmemiş işi
   dışlar; `part_of` haritada gruplar (UI sonraki iş). Kalıcı numara: org başına `ctr-items` sayaç stream'i,
   `ItemNumberTaken {}` olayının **sürümü** numaradır (expectedVersion yarışı 409 → tekrar), `WorkItemCreated` `no`
   taşır. Mevcut işler bir kerelik göçle oluşturulma sırasına göre numaralanır. MCP ve REST `#12`, `wi-…` ve tekil id
   öneki (`e646`) kabul eder; `list_items { query }` numara ve id'de de arar. `create_items[]`: her girdi isteğe bağlı
   `key`; olay id'si `(org, key)`'den türetilir (uuid v5), tekrar denemede foldbase 409 → API var olan işi döner
   (deploy boşluğundaki çift kayıt sorunu). `after: <id>` sırayı `pri`/`order` yerine açık tutar.

6. **Kimlik referansları.** Kişi alanları (`owner`, `reviewer`, `lead`, `members`, `assignee`, `by`, `to`) referans
   taşır: `user:<iam id>` ya da `agent:<name>`. API ad kabul eder ve org üyeleri + agent listesinden çözer; çözemezse
   400 `unknown_person` (sessizce kabul yok). `plan.json` ve MCP `people: {ref → ad}` döner, günlük ad gösterir.
   Mevcut metin değerler göç edilmez, okurken eşlenir (uygulamada ADR'nin göç fikrinden sapıldı: ad metni zaten
   görünen ad; göç gerekirse ayrı iş). Üye listesi org-service'ten yalnız kullanıcının oturumuyla gelir; bwt_ ve agent
   token'ında adlar iam `resolveUsers`'tan. `whoami` org erişimi olmasa da `actor`'ü ve nedenini döner.

7. **İki gelen kutusu, yeni olay yok.** Operatör `inbox`: bana düşen istekler (onay + soru), reviewer olduğum
   review'lar, bana atanmış açık işler. Agent `my_updates {since}`: sahibi ya da holder'ı olduğum işlerin `since`
   sıra numarasından sonraki olayları (readAll + süzgeç; SSE `/events` gelince aynı liste push olur). Koordinatör:
   `list_items` projeler arası, `claimed | awaiting: human | stale: <dk>` süzgeçleri ve lease yaşı.

**Reddedilenler.**
- Org başına yapılandırılabilir akış, durum, tracker (Redmine): clave'yi ağırlaştırır; görüşlü tablo kodda kalır.
  Gerekirse yol hazır: `WorkflowDefined` olayı, `FiscalYearDefined` deseniyle (ADR-0005).
- clave'de özel rol ya da üyelik başına çoklu rol: roller baseworks org-service'in; özel rol gerekirse oraya istek.
  İlişkisel roller "ikinci rol" ihtiyacını zaten karşılar.
- Sohbet dökümünü clave'ye kopyalamak: gürültü; yalnız karar noktaları (istek, karar, yorum, kanıt) olay olur.
- Ayrı `Question` aggregate'ı: aynı yaşam döngüsü, iki Inbox olurdu.
- Onayı sahte bir iş olarak tutmak (prototipin `type: 'onay'` çocuk işi, bugün `plan.json`'da): iş değil, istek;
  Inbox ayrı liste, sahte iş kalkar.
- Onay beklerken lease'i uzun vermek: hile; bekleme insanın zamanıdır.
- Kısa numarayı listedeki sıradan türetmek (bugünkü `rid`): silme ve sıra değişince kayar.
- İzinleri her istekte PDP `check`'e sormak: ağ çağrısı; rol zaten elde, manifest yerelde yeter, kayıt görünürlük için.

**Sonuçlar.**
- Yeni/değişen olaylar: `ApprovalOpened {kind, proposal}`, `ApprovalDecided {answer}`, `WorkItemResumed {leaseUntil}`,
  `WorkItemCommented`, `WorkItemEvidenceAdded`, `WorkItemCreated {no}`, `ItemNumberTaken`, `LinkMade/LinkRemoved`;
  claim/progress/finish/comment'e `via`. DESIGN §5–6 bu ADR'ye göre yeniden yazılır.
- `plan.json`: işe `no`, `flow`, `allowed`, `links`, `evidence[]`; üstte `people`, `requests` (sahte onay işleri
  kalkar; web motoru Inbox'ı `requests`'ten çizer).
- MCP: `request_approval`, `ask`, `decide`, `answer`, `comment_item`, `add_evidence`, `link_items`, `inbox`,
  `my_updates`, `create_items`; `review_item` kalır; `list_items` süzgeçleri genişler.
- Kırılanlar: `PUT /items` ile durum değiştirme tabloya uyar (onay/review beklerken değişmez); `#1003` numaraları
  göçle değişir; `evidence` metni korunur.
- Uygulama sırası, her biri ayrı commit ve plan işi: (1) tablo + `allowed` + lease'siz bekleme + istek/karar + inbox
  (onay akışı işi); (2) web düğmeleri `allowed`'dan: review, onay, durum (iki web işi); (3) kimlik referansları, sahip
  doğrulama, whoami; (4) yorum, kanıt, `via`; (5) numara, arama, `create_items`, bağlar ve `claimable`;
  (6) `my_updates`, koordinatör süzgeçleri; SSE M2'nin kalanı olarak ayrı.

**Ek (2026-10-31, #64).** Bir günlük kullanımda üç agent da lease'i onay beklerken ya da sohbette kaybetti ve `claim_item`'ı
elle yineledi. Karar: lease'i lapse etmiş *kendi* işinde aynı agent'ın sonraki adımı (`progress`, `finish`, `request_approval`,
`ask`, `add_evidence`) `WorkItemClaimed {auto: true}` yazarak sessizce yeniden alır (`domain/claim.ts` `planReclaim`,
`src/lease.ts` `ensureHeld`); başkasının, sahipsiz ya da bekleyen iş eskisi gibi reddedilir. `comment` claim istemez.
