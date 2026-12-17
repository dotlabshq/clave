# 0015 — İşi kim yaptı: kişi, takım, agent, worker, istemci

**Bağlam.** Olaylar yalnız rol agent'ını taşıyor (`agent:software@basri`). Bir kişinin on penceresi aynı rolle çalışınca
hangi pencerenin, hangi istemciden adım attığı görülmüyor (#297). `via` agent'ın kendi yazdığı bir etiket, kanıt değil.
MCP oturumu da kimlik olarak yetmiyor: sunucu bir saat boşta kalan oturumu ve her deploy'da hepsini unutur, pencere yeni
bir id ile ve rolsüz gelir (#254).

**Karar.**

1. Beş ayrı kavram: **kişi** (sorumlu, her zaman insan), **takım** (birim, işin yeri), **agent** (rol; yetki burada),
   **worker** (bir kişinin bir penceresi), **istemci** (Claude Code, Codex…).
2. Worker'ın anahtarı `wk-<rastgele>`; `session_start` verir. Pencere oturumunu kaybedince anahtarı geri verir: aynı
   worker olarak sürer, `as` ve `project` söylenmediyse önceki oturumdakiler geri gelir. Anahtar yalnız aynı kişide
   geçer (`unknown_worker`). Worker gösterim içindir: yetki vermez, claim bekçisini açmaz (onu `run` yapar).
3. Ad seçilmez, rastgele de değildir: **agent / project**. `session_start` ad almaz, yalnız isteğe bağlı `topic` alır
   (≤ 80; agent kişinin isteğinden yazar).
4. Agent'ın yazdığı her olayın `metadata`'sı `{ person, session, client, worker, project }` taşır; bilineni yazılır.
   Sunucu doldurur: kişi, oturum ve istemci doğrulanmış token'dan (`on_behalf_of`, `sid`, `act`), worker ve project
   oturum kaydından. Payload'lar değişmez, eski olaylar olduğu gibi kalır.
5. `Session` akışı: `SessionStarted`'a `topic` ve `worker` (varsayılan `''`), yeni `SessionUpdated` (aynı oturumda
   yeniden `session_start`). `as`'sız `session_start` da oturumu yazar; plan profili açmaz, plan limiti sorulmaz.
6. `plan.json`: `journal[]` ve `evidenceItems[]` satırlarına isteğe bağlı `by { person, worker?, project?, client? }`.
7. Görünürlük: işler, olaylar, kişi ve worker org'un tamamına açık. `client`, `topic` ve son görülme yalnız kişinin
   kendisine, sahip ve yöneticilere; süzgeç API'dedir. Agent adımının `via`'sı da istemciyi söylediği için aynı
   süzgeçten geçer; panel onu "via" diye, doğrulanmamış olarak gösterir.
8. `plan.json` (hepsi eklemeli, hepsi türetilmiş; olay ya da saklanan durum yok):
   - `items[].working { agent, when, by, waiting? }`: işi şu an tutan pencere. `items[].stalled { when }`: agent'ın açık
     işini kimse tutmuyor (lease doldu ya da iş geri gönderildi). Sürekli işler (`ongoing`) stalled olmaz.
   - `workers[] { id, agent, person, unit, state: working|waiting|idle, items, project?, mine?, client?, topic?, started?,
     seen? }`: iş tutan pencereler herkese; boştakiler (oturumu hâlâ açık olanlar) yalnız 7. maddedeki kişilere. Birim
     agent'ın profilinden, yoksa kişinin lideri ya da üyesi olduğu birimden gelir (`codex@mehmet`).
   - `agents{}.person`: agent'ın sahibinin görünen adı.

**Reddedilenler.** *Aynı bağlantı = aynı pencere*: bir makinedeki bütün pencereler tek OAuth bağlantısını paylaşır, iki
pencere bekçisi kapanırdı. *Kişinin ya da clave'in ad seçmesi*: aynı ad iki kişide çıkar, konu adı yer tutmaz. *Payload'a
alan*: bütün olay şemaları değişirdi; kimin yazdığı iş verisi değil. *İstemci olarak `via`*: doğrulanmıyor.

**Sonuçlar.** Panel (#297 aşama 3) satırı worker ve kişiyle çizer; kenar çubuğunda Teams ve Agents listelerinin yerini
takım > kişi > worker alır, sayılar tıklanınca çıkacak iş sayısıdır. Anahtarı geri vermeyen pencere yeni bir worker olur.
Worker aramasında hata yazmayı durdurmaz, yalnız alan boş kalır. Yedek artık oturum olaylarını da geri yükler.
