# 0007 — Agent işi çekerek alır; lease heartbeat'le uzar, zamanlayıcı yokken okumada düşer

**Bağlam.** M2'nin kabulü: iki runner aynı işi claim ederse biri 409 alır; heartbeat kesilince lease düşer ve iş
`active`'e döner; onay reddedilince iş lead'e döner. Olaylar DESIGN §3'te var (`WorkItemClaimed {leaseUntil}`,
`WorkItemProgressed`, `WorkItemLeaseExpired`, Run olayları), ama iki parça eksik: heartbeat'in lease'i uzatacağı
alan ve süresi dolan lease'i düşürecek zamanlayıcı. Flect'te cron yok. Agent'lar MCP'den
çalışıyor (A7) ve kullanıcı "agent işleri çekip yapar" istiyor.

**Karar.**
- **Çekme.** Agent bir işi kendisi claim eder: iş sahipsizse ya da sahibi o agent'sa. Başkasına atanmış iş
  alınamaz (409). Claim `WorkItemClaimed {agent, runId, leaseUntil}` + gerekiyorsa `WorkItemAssigned` (sahipsizse
  agent'a) ve `WorkItemStatusChanged active` + yeni `run-<id>`'ye `RunStarted` yazar. İlk olay işin okunan
  sürümüyle yazılır: aynı anda gelen ikinci claim foldbase'ten 409 alır.
- **Lease.** Varsayılan 15 dk (1 sn–1 sa). Heartbeat `WorkItemProgressed {pct, note?, leaseUntil}`: ilerleme ve
  yeni bitiş aynı olayda; `note` varsa run'a `RunCheckpoint` da yazılır. Lease yalnız `claimed`/`running`
  durumunda geçerlidir; review ve onay beklerken süre işlemez.
- **Düşme, zamanlayıcısız.** Süresi dolmuş lease'ler o org'un işlerini okuyan her istekte düşürülür (`/plan.json`,
  claim, MCP araçları bunları okur): `WorkItemLeaseExpired` + run'a `RunFinished(failed)`, actor `system:lease`.
  Sahip korunur, iş `active` kalır, `agent_state` boşalır; aynı agent ya da sahipsizse başkası yeniden alır.
  Okuma yazmaya dönüşür ama yalnız süresi geçmiş lease varken ve sürüm kontrolüyle (eşzamanlı iki düşürmeden biri
  409 alır, yok sayılır). F7 gelince aynı fonksiyon zamanlayıcıdan çağrılır, okuma yolundaki çağrı kalkar.
- **Bitirme.** Agent `finish`: `done` → `WorkItemReviewRequested` (reviewer: işin reviewer'ı, yoksa birim lideri);
  `failed` → `WorkItemReturnedToHuman` (reviewer'a) + `RunFinished(failed)`. Review'u insan verir: kabul →
  `WorkItemReviewAccepted` + `StatusChanged done` + `RunFinished(done)`; geri → `WorkItemReviewSentBack` +
  `RunFinished(failed)`: claim düşer (eski lease geçersiz), sahip agent kalır, agent notu okuyup yeniden claim eder.
- Kurallar `apps/api/src/domain/claim.ts`'te saf fonksiyon; REST `/items/:id/{claim,progress,finish,review}`,
  MCP araçları REST'i çağırır.

**Reddedilenler.**
- API içinde `setInterval` süpürücü: hangi org'ların (tenant) işi olduğunu bilmez, her yeniden başlatmada sıfırlanır,
  çok replikada çift yazar.
- Lease'i olaysız, okurken hesaplamak (`lease_until < now` ise "boş" say): read model `running` gösterir, geçmişte
  düşüş görünmez, UI ve özetler yanlış olur.
- Ayrı `WorkItemLeaseRenewed` olayı: her heartbeat iki olay olur; ilerleme ve lease birlikte anlamlı.
- Yalnız atanmış işi claim etmek (DESIGN §5'teki eski kural): agent'ın iş çekebilmesi için önce bir insanın atama
  yapması gerekir; MCP'den çalışan agent için gereksiz adım.

**Sonuçlar.**
- `WorkItemProgressed`'e `leaseUntil` (null varsayılan; eski olaylar geçerli). `clave_work_items`'a `claimed_by`.
- Lease düşüşü okuyan isteğin gecikmesine eklenir (yalnız süresi geçmiş lease varken, iş başına 2 olay).
- Onay sınıfları (Class A/B, `/approvals`, Inbox) bu ADR'nin dışında; sıradaki adım.
