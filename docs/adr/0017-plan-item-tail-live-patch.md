# 0017 — plan.json'da günlüğün sonu, iş ayrıntısı ayrı uçtan, canlı akış yalnız değişen işi yeniler

**Bağlam.** #332 ölçümü (prod, dotlabs, 2026-12-22): `GET /app/plan.json` 4,8–6,0 sn sürüyor; ~1,2 sn sunucu, gerisi
1,9 MB gövdenin inmesi (373 iş). Gövdenin 1,1 MB'ı `items[].journal`, 0,2 MB'ı `evidenceItems`: her işin bütün
geçmişi her yenilemede yeniden gidiyor. Panel her eylemden sonra ve canlı akışın her bildiriminde (`/events`, içeriksiz:
`{ seq, type, stream }`) planın tamamını yeniden çekiyor; karar düğmesi ve canlı yenileme bu yüzden saniyeler sürüyor.
Ayrıca `buildPlan`, `EventHub`, `items.ts` ve `summaries.ts` tenant günlüğünü `readAll({ fromGlobalSeq: 0, limit:
10_000 })` ile okuyor. Bu en **eski** 10.000 olaydır: org bu sınırı geçince en yeni günlük satırları, olay akışı ve
hub'ın kuyruk noktası sessizce yanlışlanır. dotlabs henüz altında (bugünün olayları plan.json'da), ama sınır yakın.

**Karar.**

1. **plan.json işin sonunu taşır.** `items[].journal` ve `items[].evidenceItems` her işin en yeni **3** satırıdır
   (eskiden yeniye, bugünkü sırayla). Yeni isteğe bağlı alanlar `journalCount` ve `evidenceCount` toplamı verir; alan
   yoksa liste tamdır (eski plan.json, mock). Şekil değişmez; `required` değişmez.
2. **İş ayrıntısı: `GET /items/:id`.** Tek işi plan.json'daki biçimiyle döner: tam `journal`, tam `evidenceItems`,
   `links`, `allowed`. `:id` = `wi-…`, `ap-…`, `#numara` ya da tekil önek (MCP ile aynı çözüm). Yalnız o işin akışını
   okur (`readStream`); plan.json ile aynı süzgeçlerden geçer (`planForActor`, `planForRole`, ADR-0015 madde 7):
   viewer 404 alır. Satır üretimi tek yerde kalır: `buildPlan` ve bu uç aynı `itemOf(row, stream, …)` işlevini çağırır.
   MCP `get_item` bu uca geçer; panel ayrıntıyı açınca eksik satırları buradan yükler (`/app/items/[id]`).
3. **Canlı akış yalnız değişen işi yeniler.** Bildirimdeki `stream` bir iş ya da onaysa panel o işi `/app/items/:id`
   ile çeker ve planda yerinde değiştirir; `events[]` akışına işin yeni satırlarını ekler. Başka akışlar (kurulum,
   hedef, agent, oturum, özet) ya da 400 ms içinde 20'den çok iş değişirse plan.json bugünkü gibi baştan çekilir.
   Eylemden sonra da (`liveAct`) yalnız o iş çekilir. Bildirim içeriksiz kalır.
4. **Günlük sayfalanarak okunur.** Tenant günlüğünü okuyan her yer tek bir yardımcıyı kullanır (`readLog`,
   `backup.ts`'teki sayfalama gibi): 10.000'lik sayfalarla sonuna kadar. Hub'ın kuyruk noktası da böyle bulunur.
   Bu, sınırdaki yanlışlığı kapatır; maliyeti sunucuda kalır (ölçülür).

**Reddedilenler.** *İçeriği SSE ile göndermek*: görünürlük süzgeci her dinleyici için akışın içine taşınırdı;
plan.json ve item ucu tek süzgeç yeri kalsın. *JSON Patch ya da sürüm farkı*: istemci başına sunucu durumu ister;
tek işi yeniden çekmek aynı kazancı verir. *ETag / 304*: plan her olayda değişir, kazanç yok. *Günlüğü hiç
göndermemek*: kartlar ve System son adımı gösteriyor; 3 satır yeter. *`desc`'i de kesmek*: arama ve kartlar kullanıyor,
gövdenin %10'u. *Sınırı yükseltmek*: foldbase üst sınırı; sorunu erteler. *Son satırları ayrı bir tabloda tutmak*:
"cache tablosu yok" kuralı (AGENTS.md); gerekirse ikinci adımda fold alanıyla (aşağıda).

**Sonuçlar.** `plan.schema.json` iki isteğe bağlı alan alır (`journalCount`, `evidenceCount`) ve `journal`'ın
açıklaması "en yeni satırlar" olur; eski plan.json geçerli kalır. Sırayla: `readLog` ve dört okuyucu; `itemOf`
ayrımı ve `GET /items/:id` (e2e: viewer 404, agent `allowed`, tam günlük); MCP `get_item` (`just docs`); web
`/app/items/[id]`; prototip (ayrıntıda "N earlier lines" ve yükleme, canlı akışta işe göre yenileme, mock'ta sayılar
yok); ölçüm. Beklenen: dotlabs plan.json ~1,9 MB → ~0,6 MB, gzip'le ~150 KB (#332'deki gzip ayrıca); karar sonrası
yenileme tek iş (~10 KB). Sunucu süresi (~1,2 sn) bu adımda düşmez: plan.json günlüğü hâlâ baştan okur. İkinci adım
ayrı karardır: read model'lere oluşma sırası ve olay sayısı (fold `inc`) eklenip plan.json günlüğü yalnız kuyruktan
(son 7 gün) okur; hub kuyruğu foldbase'in baş noktasından alır (baseworks'e istek).
