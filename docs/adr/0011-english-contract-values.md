# 0011 — Sözleşme değerleri İngilizce

**Bağlam.** `plan.json` prototip döneminde Türkçe arayüz için yazıldı; değerler doğrudan etiket olarak kullanıldı: durum
`planlandı|devam|bitti|iptal`, tip `milestone|sürekli|onay`, agent türü `birim|çalışan|araştırma|periyodik`, döngü durumu
`aktif|onay bekliyor|durduruldu`, onay kararı `ok|red`. Olaylar baştan İngilizceydi; çeviri yalnız sözleşme sınırında
(`plan.ts` çıkış, `items.ts` giriş, MCP enum'ları). MCP ve REST aynı sözleşmeyi kullanınca dışarıdaki agent'lar ve İngilizce
docs Türkçe değerlerle karşılaştı ("Values you will see in Turkish"). clave dışarıya satılacak; sözleşme dili ürünün dili olmalı.

**Karar.**

1. Sözleşme değerleri İngilizce: durum `planned|active|done|cancelled`, tip `milestone|ongoing|approval`, agent türü
   `unit|worker|research|periodic`, döngü durumu `active|waiting_approval|paused`, karar `ok|reject`. Durum, tür ve döngü
   durumu olaydakiyle aynı; yalnız tip farklı adlanır (olayda `periodic`, sözleşmede `ongoing`).
2. Tek yer: `packages/schema/src/contract.ts` (değerler, takma adlar, tip ↔ olay eşlemesi); `plan.schema.json` aynı.
3. **Eski Türkçe değerler girişte takma ad** (REST `POST/PUT /items`, MCP `status`/`type`, seed): mevcut agent'lar ve
   prototip formu kırılmaz. Çıkış her zaman İngilizce. MCP şeması yalnız İngilizce değerleri gösterir.
4. Prototip motoru Türkçe değerlerle çalışmaya devam eder: planı her alışta (`toUi`, ilk yükleme ve `reloadPlan`) çevirir;
   arayüz değişmez. Yazarken giden Türkçe değeri API takma ad olarak kabul eder.
   **Güncelleme (2026-10-31, iş #76):** panel arayüzü İngilizceye geçti; motor artık doğrudan sözleşme değerleriyle çalışır,
   `toUi` kalktı. Durumların görünen adı motorda `STATUS_LABEL`'dan.
5. Arayüz metni #76'da, günlük satırları, API hata mesajları, MCP açıklamaları ve örnek plan #77'de İngilizceye geçti.

**Reddedilenler.** Olay adlarını değiştirmek (gerek yok, zaten İngilizce). Takma adsız geçiş (çalışan agent'lar kırılırdı).
Motoru İngilizce değerlere taşımak (30+ yerde değer ve etiket iç içe; risk büyük, kazanç yok — çeviri tek fonksiyonda).

**Sonuçlar.** `data/plan.mock.json` İngilizce değerlerle. API sürümüyle web de çıkar (motor İngilizce planı okumalı).
Takma adlar en az bir sürüm kalır; kaldırmak ayrı iş ve duyuru ister.
