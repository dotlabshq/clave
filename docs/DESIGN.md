# DESIGN — veri modeli, olaylar, akışlar

## 1. Zoom modeli

Tek ağaç, iki eksen. Zaman: Mali yıl → Dönem. Organizasyon: Şirket → Birim → İş.
Dönemler org takviminden gelir (ADR-0005): mali yıl başına özel dönem listesi; varsayılan
takvim yılı + `Q1`–`Q4`.

| Seviye | Düğüm | Kim yazar | Kaynak |
|---|---|---|---|
| L0 | `fy/<fy>` ve `fy/<fy>/line/<line>/p/<key>` hücreleri | AI (summarize) | `SummaryWritten` |
| L1 | `fy/<fy>/p/<key>/unit/<unit>` | AI | `SummaryWritten` + `clave_work_items` sayımı (API) |
| L2 | iş listesi | insan + agent | `clave_work_items` projeksiyonu |
| L3 | tek iş | insan + agent | stream geçmişi |

Kural: **insan yalnızca yaprakları yazar.** İç düğüm metni yoksa UI "özet yok" gösterir, asla
elle doldurulmaz.

Stale tanımı: düğümün altındaki son olayın `globalSeq` değeri, düğümün son `SummaryWritten.inputs_seq`
değerinden büyükse düğüm stale'dir. UI "özet güncel değil" rozetini bundan türetir.

Girdiler (`apps/api/src/summaries.ts`): L1 = o dönem ve birimin işleri; L0 hücresi = o dönemde hedefi (yoksa projesi) o iş koluna
bağlı işler + iş kolunun hedefleri; yıl = L0 hücre özetleri + hedefler. Böylece stale aşağıdan yukarı yayılır.
Yazan yalnız agent: `GET /summaries/stale` → LLM (agent'ın kendisi) → `POST /summaries`; MCP `list_stale_summaries`,
`write_summary`. Hedefi ve iş kollu projesi olmayan iş L0 hücresine düşmez. plan.json'da stale bayrağı yok (şema değişikliği = ADR).

## 2. Kimlikler

- **İnsan**: iam'daki kullanıcı (`sub`, OIDC ile girer). foldbase'e `uid` olarak gider.
- **Agent**: iam'daki agent (kişiye ait); foldbase'e `service` rolüyle, `actor: "agent:<id>"`.
- **Yatırımcı**: org'da `viewer` rolü; sadece `/v1/query`, sadece `summaries` ve `goals`.

Birim lideri (`leads[unit]`) agent işlerinin varsayılan reviewer'ıdır.

## 3. Stream'ler ve olaylar

Payload'lar `packages/schema/src/events.ts`'de zod ile tanımlı. foldbase kuralları:
olay adları **tüm aggregate'lar arasında tekil** (fold olayı adıyla eşler, stream tipine bakmaz),
fold yalnız payload'ı kopyalar (hesap yok; türetilmiş değerler API'de hesaplanıp payload'a yazılır),
payload'da olmayan alan kolonu NULL yapar (kısmi güncelleme yok). Read model satırı stream id'siyle
anahtarlanır.

### calendar (`cal-<fy>`, mali yıl başına) — ADR-0005
Org başına tek takvim (tenant = org); her mali yıl kendi stream'i, böylece read model'de yıl başına satır.
| Olay | Payload | Kim |
|---|---|---|
| `FiscalYearDefined` | fy, periods[`{key, label, start, end}`] (sıralı, mutlak tarih, `end` hariç), remap? (eski key → yeni key) | insan (admin) |

Tanımsız yıl = takvim yılı, `Q1`–`Q4`. Yılı işli bir takvimi değiştirmek `remap` ister; API
etkilenen işlere `WorkItemPeriodChanged` yazar, eşlenmemiş dönemde iş kalırsa reddeder.

### Org yapısı: unit (`unit-<key>`), line (`line-<key>`), goal (`goal-<fy>-<key>`), agent (`ag-<name>`)
- `UnitDefined {key, name, lead, members[]}` — birim, lideri (agent işlerinin varsayılan reviewer'ı) ve üyeleri.
- `LineDefined {key, name, sub, order}` — L0 satırları.
- `ProjectDefined {key, name, sub, line?, repo?}` — işin "nerede"si (ADR-0006); iş `project` taşır.
- `GoalDefined {key, fiscalYear, line, title}`, `GoalProgressReported {progress}`.
  **Sayısal ölçü ve ölçüm** (ADR-0016): `GoalDefined.measure { unit, start, target }` (isteğe bağlı) ve
  `GoalMeasured { value, at, note }`; düzeltme yeni bir ölçümdür. Read model son ölçümü taşır (`measured_value`,
  `measured_at`), dönem serisi olay akışından okunur.
  **Hedef ilerlemesi** (`apps/api/src/goal-progress.ts`): ölçüsü ve ölçümü varsa `(son − start) / (target − start)`;
  yoksa `GoalProgressReported` yazılmışsa o değer; o da yoksa hedefe
  bağlı işlerden türetilir — aynı mali yılda, iptal olmayan işler içinde biten oranı (0–100, yuvarlanmış), bağlı
  iş yoksa 0. plan.json `years[fy].goals[].progress`, `list_goals` ve özet girdileri aynı hesabı kullanır;
  prod'da kimse rapor yazmadığı için değer işlerden gelir.
- `UnitArchived`/`UnitRestored`, `LineArchived`/`LineRestored`, `ProjectArchived`/`ProjectRestored`, `GoalArchived`/`GoalRestored` (`{reason}` / `{}`) — silme yok, arşiv (ADR-0008); read model `archived` 1/0.
- **Kapasite** (ADR-0016): `ProjectSettingsChanged.capacity` ve `AgentCapacitySet {capacity, by, at}`: aynı anda yürüyen
  iş sayısı ya da `null`. Yük `apps/api/src/load.ts`'te hesaplanır (içinde bulunulan dönemde `active` olup insan
  beklemeyen işler / kapasite) ve plan.json'a `load {used, capacity}` olarak düşer; sınır değildir.
- `AgentRegistered {name, unit, kind (unit|worker|research|periodic), tools[], description}` — claim/activate
  akışı M2'de bu stream'e eklenir.

### work_item (`wi-<uuidv7>`)
| Olay | Payload | Kim |
|---|---|---|
| `WorkItemCreated` | no? (kalıcı numara, faz 5; eski olaylarda yok), title, unit, period (`<fy>/<key>`), fiscalYear, dueAt?, type (`milestone`\|`periodic`\|`approval`\|`research`), goal?, description, pri | insan/agent/loop |
| `WorkItemAssigned` | owner, ownerKind (`human`\|`agent`), reviewer? — durumu değiştirmez | insan |
| `WorkItemClaimed` | agent, runId, leaseUntil, via?, auto? — agent_state `claimed` (sırada); `auto`: lease'i lapse etmiş kendi işi agent'ın sonraki adımı sessizce yeniden aldı (#64) | agent (expectedVersion ile yarış) |
| `WorkItemProgressed` | pct, note, leaseUntil, via? — agent_state `running` | agent |
| `WorkItemProgressNoted` | pct, note?, via? — insan beklenirken (`waiting_*`) ilerleme notu: yalnız pct; durum ve lease değişmez (#64) | agent |
| `WorkItemStatusChanged` | status (`planned`\|`active`\|`done`\|`cancelled`), reason? | insan/agent/api |
| `WorkItemApprovalRequested` | approvalStream, cls (`A`\|`B`), why, assignee — agent_state `waiting_approval` | api |
| `WorkItemInputRequested` | approvalStream, question, assignee — agent_state `waiting_input` (ADR-0010) | api |
| `WorkItemResumed` | from (`approval`\|`review`\|`input`), note?, leaseUntil? — lease yanıt anından yeniden başlar | api |
| `WorkItemReviewRequested` | reviewer, artifacts[], via? | agent |
| `WorkItemReviewAccepted` / `WorkItemReviewSentBack` | note | insan |
| `WorkItemReturnedToHuman` | to, reason, via? | api |
| `WorkItemEdited` | düzenlenebilir alanların **tam hali**: title, description, goal, pri, evidence, dueAt | insan |
| `WorkItemPeriodChanged` | period, fiscalYear, reason (`moved`\|`calendar_remap`) | insan/api |
| `WorkItemUnitChanged` | unit, from, reason (`unit_archived`) | api (birim arşivinde açık işler taşınır, ADR-0008) |
| `WorkItemCommented` | text, via? — günlük satırı; durum değişmez; read model yalnız `comment_count` sayar | insan/agent (ADR-0010 faz 4) |
| `WorkItemEvidenceAdded` | kind (`commit`\|`pr`\|`url`\|`test`\|`session`), ref, note, via? — iş başına en çok 20 (API olay geçmişini sayar); `evidence_count` | tutan agent, sahip, reviewer, lider, yönetici |

`via` (faz 4): adımın hangi yüzden geldiği ("claude-code", "web", "mcp"); isteğe bağlı etiket, kural değil. `plan.json` günlük
satırına ve `evidenceItems`'a olduğu gibi geçer. İşin `evidence` metni (serbest kanıt) korunur; yapılı kanıt ayrı listedir.
| `WorkItemLeaseExpired` | agent, runId | api (zamanlayıcı) |

### person (`person-<eski id>`) — kişi birleştirme
- `PersonMerged {from, to}` (`POST /person-merges`, MCP `merge_person`, sahip/yönetici): eski bir `user:<id>` (ör. kimlik
  sıfırlaması öncesi, iam'da yok) artık `to` üyesidir. Olaylar değişmez; `clave_person_merges` okurken eşlenir: görünen ad,
  sahiplik (`owner_of`), aktör. Çözülemeyen `user:<id>` günlükte "kişi <id'nin ilk 8'i>" diye görünür, ham ref değil.

### counter (`ctr-items`), batch (`batch-<key>`), link (`lnk-<id>`) — ADR-0010 faz 5
- `ItemNumberTaken {item, no}` — org başına tek sayaç stream'i; expectedVersion ile yazılır, olayın sürümü = numara. İş
  açılırken önce numara alınır (`apps/api/src/items.ts` nextNumber, yarışta yeniden dener), `WorkItemCreated {no}` onu taşır.
  Sayaçtan önce açılmış işler `POST /items/renumber` (MCP `number_items`, sahip/yönetici) ile oluşma sırasıyla numara alır:
  `WorkItemNumbered {no}` iş stream'ine yazılır, idempotent. Referans kuralı (`src/refs.ts`): `wi-<uuid>`, `#12` / `12`, ya da tekil id öneki
  (en az 4 karakter; belirsiz 409 `ambiguous_ref`); REST `/items/:id/*` ve MCP araçları aynı kuralla çözer.
- `ItemsBatchCreated {key, items[]}` — `POST /items/batch {key?, items[]}`: hepsi doğrulanır, sonra açılır; `key` verilirse
  `batch-<key>` stream'i idempotency kaydıdır: aynı anahtar ikinci kez aynı id'leri döner (`replay: true`).
- `LinkMade {from, to, kind: blocks|relates}`, `LinkRemoved {reason}` — bağ kendi stream'i; `clave_links` satırı kaldırılınca
  `removed` 1 olur, geçmiş kalır. `blocks`: `from` açıkken `to` çekilemez (`list_items {claimable}` dışarıda bırakır); `relates`
  bilgi. `plan.json` işe `links[] {id, kind, item, dir: out|in}` koyar.

### approval (`ap-<id>`) — istek: onay ya da soru (ADR-0010)
| Olay | Payload |
|---|---|
| `ApprovalOpened` | parent, cls, why, assignee, summary, title, description, pri, kind (`approval`\|`question`), proposal `{action, plan[], files[], risks[], needs[], options[]}` |
| `ApprovalDecided` | decision (`ok`\|`reject`), note, by (`user:<id>`), answer (soruda cevap metni) |

### run (`run-<id>`) — Clave çalışma kaydı
| Olay | Payload |
|---|---|
| `RunStarted` | item, agent, tools[] |
| `RunCheckpoint` | step, state (serbest JSON), cost |
| `RunEscalated` | cls, why, approvalStream |
| `RunResumed` | fromCheckpoint |
| `RunFinished` | result (`done`\|`failed`), artifacts[], cost (toplam) |

### heartbeat (`hb-<agent>`), loop (`loop-<id>`), summary (`sum-<node>`)
- `AgentHeartbeat {agent, at}` — ayrı kategori, gürültüyü ana akıştan ayırır.
- `LoopDefined {name, trigger, triggerLabel, agent, scope, instructions}`, `LoopStatusChanged {status}`,
  `LoopRan {at, result, note, itemsTouched[]}`.
- `SummaryWritten {node, text, delta[], warnings[], progress?, risk?, inputs_seq, model}` (progress/risk: L0
  hücreleri), `SnapshotTaken {node, inputs_seq, label}`.

## 4. Projeksiyonlar (read model)

Adlar `clave_` önekli: foldbase'de projeksiyon tanımları tek ad alanı, aynı foldbase'i paylaşan
servislerle (iam: `users`, `api_tokens`) çakışmamalı. Kolonlar snake_case, SQL anahtar kelimesi değil.

| Ad | Key | Kolonlar | Besleyen olaylar |
|---|---|---|---|
| `clave_calendar` | stream (`cal-<fy>`) | fy, periods (JSON) | `FiscalYearDefined` |
| `clave_units` / `clave_lines` / `clave_projects` / `clave_goals` / `clave_agents` | stream | slug, name, … (org yapısı) | org yapısı olayları |
| `clave_work_items` | stream | title, unit, period, fiscal_year, due_at, type, status, owner, owner_kind, reviewer, goal, description, pri, pct, agent_state, approval_stream, run_id, lease_until, evidence | work_item olayları |
| `clave_approvals` | stream | parent, cls, why, assignee, summary, title, description, pri, kind, proposal (JSON), decision, note, answer, decided_by | approval olayları |
| `clave_runs` | stream | item, agent, state, last_step, cost | run olayları |
| `clave_summaries` | stream (`sum-<node>`) | node, text, delta, warnings, inputs_seq, model | `SummaryWritten` |
| `clave_loops` | stream | name, agent, scope, trigger_spec, last_run, last_result, last_note | loop olayları |
| `clave_agent_heartbeats` | stream (`hb-<agent>`) | agent, last_heartbeat | `AgentHeartbeat` |

L1 sayıları projeksiyon değil: fold önceki durumu bilmez; API `clave_work_items`'ı
unit + period ile sorgulayıp sayar.

Policy'ler (`X-Auth-UID/Role` ile, foldbase'e yalnız API konuşur): `clave_work_items` →
`owner = :auth_uid OR reviewer = :auth_uid`, `lead` ve `service` hepsi; `clave_summaries` herkes;
`clave_approvals` → `assignee = :auth_uid`; `runs`, `heartbeats` → `service`. `IN (:auth_units)`
foldbase'de yok; birim bazlı görünürlük o gelene kadar API filtresi.

## 5. Durum makinesi ve akış tablosu (apps/api/src/domain/state-machine.ts, workflow.ts)

```
                 Assigned(agent)        Claimed
planned ───────────────────────► active ─────► running ──Progressed──►
                                                   │
                        ┌──────────────────────────┤ request (cls A|B) / ask
                        ▼                          │
                 waiting_approval ◄─ ApprovalRequested      waiting_input ◄─ InputRequested
                        │ Decided(ok)  → Resumed{leaseUntil} → running        │ Decided{answer} → Resumed → running
                        │ Decided(reject) → ReturnedToHuman → planned (owner = reviewer ya da lider)
                        ▼
                 running ──ReviewRequested──► review ──Reviewed(accept)──► done
                                                │ Reviewed(back) → running
       LeaseExpired → running ⇒ active, owner korunur, claim düşer, lead'e bildirim
```

`agentState` türetilmiş alandır: `claimed|running|waiting_approval|waiting_input|review|done|failed`.

ADR-0010 (`domain/workflow.ts`): akış durumu `flow = agent_state ?? status`; tek tablo *geçiş · nereden · kim* (org rolü +
ilişkisel roller `owner_of`, `reviewer`, `lead`, `holder` + tür `human`/`agent`). Her komut ucu önce `require(actor,
item, geçiş)`, sonra olayları yazar; `plan.json` her işe `allowed: [...]` koyar, UI ve MCP düğmeleri yalnız oradan.
`waiting_*` ve `review`'da lease işlemez. `waiting_*`'da tutan agent `progress` (not, `WorkItemProgressNoted`) ve `add_evidence`
yazabilir, `finish`/`request_approval`/`ask` 409 `waiting`; `review`'da `progress` da 409 (#64). decide/answer/review yalnız reviewer,
birim lideri, owner/admin. `comment` her akış durumunda (kapalı işte de) yazabilen herkesten; `add_evidence` açık işe,
işle ilişkisi olandan (`holder`, `owner_of`, reviewer, lider, owner/admin); ikisi de tabloda, `allowed`'da görünür (faz 4).

Kişi referansları (ADR-0010 faz 3, `src/people-refs.ts`): kişi alanları (sahip, reviewer, assignee, `to`) yeni yazımlarda
insan için `user:<iam id>`, agent için plandaki ad taşır. API ad, e-posta, id ya da referans kabul eder ve çözer; kurulumdaki
adlar (lider, üyeler) üye olmasalar da kabul; bilinmeyen 400 `unknown_person`, aynı adlı iki üye 409. Eski kayıtlar ad metni
taşır, göç yok: okurken eşlenir. Üye listesi org-service'ten yalnız kullanıcının web oturumuyla gelir (clave-api'nin kendi
kimliğine verilmiyor); bwt_ ve agent token'ında adlar iam `resolveUsers`'tan. `plan.json` sahip/reviewer/lider/günlük
`who` alanlarında görünen adı verir; `people` listesi kurulum adları + agent'lar + üyeler. `whoami` org erişimi olmasa da
`{org: null, role: none, actor, reason}` döner.

ADR-0007 (uygulanan, `src/claims.ts`, `domain/claim.ts`): agent işi çeker (sahipsiz ya da kendi; claim sahipsiz işi
agent'a atar ve `active` yapar); heartbeat `WorkItemProgressed {leaseUntil}` lease'i uzatır; süresi dolan lease okumada
düşer (`system:lease`, zamanlayıcı F7 gelene kadar); review geri gönderilince claim düşer, agent yeniden claim eder.
Sessiz yeniden claim (#64, `src/lease.ts` `ensureHeld`, `domain/claim.ts` `planReclaim`): lease'i dolmuş (düşmüş ya da henüz
düşmemiş) **kendi** işinde aynı agent'ın `progress`/`finish`/`request`/`ask`/`evidence` çağrısı önce `WorkItemClaimed {auto}`
(gerekirse önünde `LeaseExpired`) yazar, yeni run açar, sonra adımı yapar; günlükte "lease dolmuştu, yeniden claim aldı".
Başkasının, başkasındaki, sahipsiz ya da review/onay bekleyen iş eskisi gibi reddedilir (`not_holder`); `comment` claim istemez.
Class C işler `ReviewRequested` atlayıp `Finished(done)` ile kapanır.

## 6. İstek akışı: onay ve soru (uçtan uca, ADR-0010, `src/approvals.ts`)

1. İşi tutan agent `POST /items/:id/request {action, confidence, why, summary, plan[], files[], risks[], needs[]}`
   (MCP `request_approval`). Sınıf `classify(action, confidence)`: C ise istek açılmaz, agent devam eder. A/B ise
   API `ap-<id>`'ye `ApprovalOpened {kind: approval, proposal}`, işe `ApprovalRequested`, run'a `Escalated` yazar;
   sıra approval → item → run. Soru: `POST /items/:id/ask {question, options[]}` (MCP `ask`) → `ApprovalOpened
   {kind: question}`, işe `InputRequested`, run'a `Checkpoint`.
2. İş `waiting_approval` / `waiting_input`: lease işlemez (donuk), claim korunur; agent `progress` ile not ve yüzde
   (`WorkItemProgressNoted`, lease değişmez) ve `add_evidence` yazar, bitiremez ve yeni istek açamaz (#64). Assignee işin
   reviewer'ı, yoksa birim lideri. İnsan `GET /inbox` (MCP `inbox`) ile görür: açık istekler teklifiyle + review
   bekleyen işler; `GET /approvals?all=1` hepsi. `plan.json.requests` aynı liste.
3. `POST /approvals/:id/decide {decision, note}` (MCP `decide`), yalnız insan: `ok` → `ApprovalDecided` + işe
   `Resumed {from: approval, note, leaseUntil}` + run `Resumed`; agent kaldığı yerden sürer, lease yanıt anından
   başlar. `reject` (not zorunlu) → `ApprovalDecided` + `ReturnedToHuman {to: reviewer ya da lider}` + run
   `Finished(failed)`: iş `planned`, sahibi insan.
4. `POST /approvals/:id/answer {answer}` (MCP `answer`): `ApprovalDecided {ok, answer}` + `Resumed {from: input,
   note: answer, leaseUntil}`. Cevap işin günlüğünde "kaldığı yerden devam etti: …" olarak görünür; agent
   `get_item` ile okur (SSE/`my_updates` sonraki faz).

Her adım olay; UI'daki "Events" paneli stream geçmişidir, ayrı journal yoktur. Class A kuralı (prod'a dokunan,
dışarı yayınlayan, silen adım onaysız yapılmaz) agent sözleşmesidir: API agent'ın clave dışındaki eylemini göremez,
isteği ve kararı kayda geçirir.

## 7. Loop'lar

`LoopDefined.trigger`: `{kind:"schedule", cron}` | `{kind:"event", streamType, type, where}` |
`{kind:"webhook", source}`. Loop runner (`apps/api/src/domain/loops.ts`) schedule için cron,
event için SSE filtresi dinler; eşleşince ilgili agent'a `Created`+`Assigned` ya da doğrudan
çağrı yapar, sonunda `LoopRan` yazar. Summarize de bir loop'tur (`schedule`, agent `summarizer`).

## 8. plan.json

`tools/summarize` çıktısı; şema `packages/schema/src/plan.schema.json`. Prototip ve web aynı
dosyayı okur. İçerik: `years[y].goals`, `years[y].quarters[q].cells[line]`, `years[y].unitSummaries`,
`years[y].summary.{delta,warnings}`, `items[]`, `agents{}`, `workers[]` (kim çalışıyor, ADR-0015), `loops[]`. Mock örneği `data/plan.mock.json`.

ADR-0005 ile `quarters` → yılın sıralı `periods` listesi olacak. Şema değişikliği ayrı adım; UI varsayılan
takvimle bugünkü gibi dört sütun gösterir.

## 8a. Yedek ve geri yükleme (ADR-0009, `apps/api/src/backup.ts`)

Yedek, org tenant'ının olay günlüğüdür: `{format: "clave-backup", version: 1, org, takenAt, takenBy, lastSeq,
events: StoredEvent[]}`. `GET /backup` (owner/admin) indirir. `POST /restore` yalnız olaysız org'a yükler: org
`POST /orgs { empty: true }` ile takvimsiz açılır. Dosya önce doğrulanır (bilinen olay türü, payload şeması,
stream sürümleri kesintisiz, sıra artan), sonra olaylar aynı sırayla eklenir. Olay id'leri yenidir, çünkü
`events.id` tenant'lar arasında tekil. Orijinal id ve zaman `metadata.restoredFrom` ile `metadata.recordedAt`'te
durur; günlük zamanı oradan okunur. `SummaryWritten`/`SnapshotTaken`'ın `inputs_seq`'i yeni sıraya çevrilir.
MCP: `export_org`, `import_org`. Web: Ayarlar → Org "Yedeği indir", yeni org formunda yedek dosyası.

## 8b. Canlı akış ve pano (`apps/api/src/events.ts`, `prototype/plan-map.html` Pano)

`GET /events` org'un olay günlüğünü SSE ile verir. İstemciye olay değil **bildirim** gider: `{seq, type, stream}`
(`id:` = globalSeq, 25 sn'de `: ping`). Payload ve aktör akışa çıkmaz; istemci `plan.json`'ı yeniden okur, böylece rol
süzgeci (`planForRole`) ve görünen adlar tek yerde kalır. clave-api foldbase'e tenant başına tek `subscribe` açar
(ilk dinleyen açar, sonuncu kapatır), günlüğün ucundan başlar (foldbase `subscribe` baştan oynatır; uç `readAll` ile
bulunur, plan.json'un yaptığı okuma), hata gelince taze istemciyle yeniden açar (service token 10 dk).

Web: `/app/events` route'u API akışını oturumun token'ıyla tarayıcıya aktarır (token tarayıcıya gitmez); `PlanMap`
bir `EventSource` açar, bildirimleri 400 ms'de birleştirip motora `clave:changed` DOM olayı yollar; motor planı
`claveReload` ile tazeler (kullanıcı bir alana yazıyorsa alandan çıkana kadar bekler). Tarayıcı kopan bağlantıyı
kendisi yeniler; her yeniden bağlanmada bir kez tazelenir (aradaki olaylar kaçmış olabilir).

Pano sürükle-bırak: kart yalnız durumunu değiştirebilecek kişiye sürüklenir (`allowed` içinde `activate`/`plan`/`close`/
`cancel`/`reopen`); onay kartı, agent'ta olan (claimed/running) ve insan bekleyen iş (onay, soru, review) sürüklenmez,
"Bekliyor" sütununa bırakılmaz. Bırakma `PUT /items/:id` ile aynı akış tablosundan geçer; yetki UI'da değil REST'te.
plan.json şeması değişmedi.

## 9. foldbase istekleri (ayrı repoya)

- `POST /admin/rebuild { upToSeq }`: belirli `globalSeq`'e kadar görünüm (çeyrek başı anlık görüntü).
  Gelene kadar: summarize her çeyrek başı `SnapshotTaken{inputs_seq}` olayı yazar, UI oradan okur.
- `where` içinde `IN (:auth_units)` benzeri liste bağlama; yoksa birim başına policy satırı.

## 10. Açık sorular

- Lease süresi: agent tipine göre mi (araştırma 2 saat, periyodik 15 dk) tek mi?
- Reviewer'ı agent önerebilir mi, yoksa her zaman lead mi?
- Yatırımcı görünümü ayrı deploy mu (salt `summaries` read model'i), aynı web mi?
