# apps/api — clave-api (Hono BFF, ADR-0004)

foldbase'e yazan ve okuyan tek katman. Açılışta `packages/schema`'daki projeksiyon ve policy
tanımlarını kaydeder (idempotent), sonra dinler.

```bash
just infra      # foldbase :3401 + auth :3103 + org :3106
just dev-org    # dev kullanıcısına dotlabs org'u (owner); seed tenant'ı = org id
just api        # http://127.0.0.1:3002
just seed       # data/plan.mock.json → foldbase olayları (tenant doluysa yazmaz)
just api-test   # kabul (mock'la aynı plan) + kimlik + org e2e (gerçek auth/org-service)
```

| Yol | Ne | Kimlik |
|---|---|---|
| (kimlik) | JWT (auth-service) ya da iam token'ı `bwt_…` (`src/principal.ts`): agent token'ı org'u sabit, rol `agent` (iş yazar, kurulum/kişiler kapalı); kişisel token kullanıcının rolüyle, org `X-Org-Id`'den ya da token'dan | — |
| `GET /healthz` | `{ok, service, foldbase}`; foldbase'e ulaşılamazsa 503 | açık |
| `GET /orgs` | kullanıcının org'ları ve rolü (org-service'ten) | Bearer |
| `POST /orgs` | `{name, sample?}`: kullanıcının token'ıyla org açar (sahibi o), slug addan; bu yılın takvimini varsayılan Q1–Q4 yazar; `sample` yalnız DEMO_MODE | Bearer |
| `GET /whoami` | `{org: {id, slug, name}, role, actor}`: token'ın (bwt_, agent) ya da `X-Org-Id`'nin org'u; org erişimi yoksa `{org: null, role: none, actor, reason}` (ADR-0010) | Bearer |
| `POST /items/:id/claim` | `{lease_sec?, via?}` (ADR-0007): sahipsiz ya da kendi işini al; run açılır, iş devam; yarışta 409 | Bearer + org, **yalnız agent** |
| `POST /items/:id/progress` | `{pct?, note?, lease_sec?, via?}`: heartbeat, lease'i uzatır; not run günlüğüne; `waiting_*`'da yalnız not ve yüzde (lease donuk, yanıtta `waiting`); lease'i dolmuş kendi işi önce sessizce yeniden alınır (progress/finish/request/ask/evidence; günlükte `auto` claim) (#64); `note`, `evidence` ve kanıt `ref`/`note` en çok `NOTE_MAX` = 1000 karakter (#66) | Bearer + org, işi tutan agent |
| `POST /items/:id/finish` | `{result: done\|failed, note?, evidence?, via?}`: done → review (reviewer/lider), failed → insana | Bearer + org, işi tutan agent |
| `POST /items/:id/review` | `{result: accept\|back, note?}`: kabul → bitti; geri (not zorunlu) → claim düşer, agent yeniden alır | Bearer + org, insan |
| `POST /items/:id/request` | `{why, action?, confidence?, summary?, title?, plan?[], files?[], risks?[], needs?[]}` (ADR-0010, `src/approvals.ts`): Class A/B → istek açılır, iş onay bekler (lease durmaz); Class C → `{opened: false}` | Bearer + org, işi tutan agent |
| `POST /items/:id/ask` | `{question, options?[]}`: soru; iş cevap bekler | Bearer + org, işi tutan agent |
| `POST /person-merges` | `{from, to}` (`src/person-merge.ts`): eski user id'sini bir üyeye bağlar (`PersonMerged`); eski kayıtlar okurken o üyenin olur | Bearer + org, sahip/yönetici |
| `POST /items/renumber` | göç (faz 5): numarasız işlere oluşma sırasıyla numara (`WorkItemNumbered`); idempotent | Bearer + org, sahip/yönetici |
| `POST /items/batch` | `{key?, items[]}` (faz 5): 1–50 iş, hepsi doğrulanır sonra açılır; `key` idempotency (aynı anahtar → aynı id'ler, `replay: true`) | Bearer + org, yazabilen |
| `POST /items/:id/links` | `{to, kind?: blocks\|relates}` (faz 5, `src/links.ts`): bağ kurar; `blocks` `to`'yu claim'e kapatır; kendine 400, tekrar 409 | Bearer + org, yazabilen |
| `DELETE /links/:id` | bağı kaldırır (geçmiş kalır) | Bearer + org, yazabilen |
| `POST /items/:id/comment` | `{text, via?}` (ADR-0010 faz 4, `src/comments.ts`): günlüğe yorum; her durumda, kapalı işte de | Bearer + org, yazabilen herkes |
| `POST /items/:id/evidence` | `{kind: commit\|pr\|url\|test\|session, ref, note?, via?}`: yapılı kanıt; açık işe, en çok 20 (409 `evidence_limit`); `plan.json` işe `evidenceItems[]` | Bearer + org, tutan agent / sahip / reviewer / lider / yönetici |
| `GET /inbox` | `{requests, reviews}`: açık istekler (teklifiyle) ve review bekleyen işler | Bearer + org, insan |
| `GET /approvals` | açık istekler; `?all=1` hepsi | Bearer + org, viewer hariç |
| `POST /approvals/:id/decide` | `{decision: ok\|reject, note?, lease_sec?}`: ok → `Resumed` (lease yeniden), reject (not zorunlu) → iş lidere döner | Bearer + org, insan |
| `POST /approvals/:id/answer` | `{answer, lease_sec?}`: soruya cevap → `Resumed`, cevap günlükte | Bearer + org, insan |
| `GET /summaries/stale` | güncel olmayan özet düğümleri (L1, L0, year) ve girdileri, aşağıdan yukarı; `?year&level&all=1` (`src/summaries.ts`) | Bearer + org, viewer hariç |
| `POST /summaries` | `{node, inputs_seq, text, model, warnings?, delta?, progress?, risk?}` → `SummaryWritten`; progress/risk yalnız L0 | Bearer + org, **yalnız agent** |
| `GET /plan.json` | plan.json sözleşmesi, `X-Org-Id`'nin org'u için; viewer'a yalnız L0/L1 + hedefler | Bearer + org |
| `GET /setup` | takvim yılları, birimler, iş kolları, hedefler (`src/setup.ts`) | Bearer + org, owner/admin |
| `POST /setup/years` | `{fy}`: yılı varsayılan Q1–Q4 dönemleriyle takvime ekler; varsa 409 | Bearer + org, owner/admin |
| `POST /setup/units`, `PUT /setup/units/:key` | `{name, lead?, members?}`: anahtar addan, değişmez; lider ekibe eklenir | Bearer + org, owner/admin |
| `POST /setup/lines`, `PUT /setup/lines/:key` | `{name, sub?}`: sıra eklenme sırası | Bearer + org, owner/admin |
| `POST /setup/projects`, `PUT /setup/projects/:key` | `{name, sub?, line?, repo?}` (ADR-0006): iş kolu verilirse tanımlı olmalı | Bearer + org, owner/admin |
| `POST /setup/goals`, `PUT /setup/goals/:fy/:key` | `{fy, line, title}`: yıl takvimde, iş kolu tanımlı olmalı | Bearer + org, owner/admin |
| `POST /setup/{units,lines,projects}/:key/{archive,restore}`, `POST /setup/goals/:fy/:key/{archive,restore}` | ADR-0008: silme yok. Arşiv `{reason?}`; birimde açık iş varsa `{moveTo}` ile taşınır, yoksa 409 `has_open_items`; proje/hedefte açık iş, iş kolunda bağlı hedef/proje 409. Arşivdekine yeni bağ yok | Bearer + org, owner/admin |
| `POST /items` | `{year, q, unit, title, owner?, status?, type?, goal?, evidence?, desc?}` (sözleşme değerleri İngilizce, ADR-0011: status `planned\|active\|done\|cancelled`, type `milestone\|ongoing`; eski Türkçe değerler takma ad): Created + Assigned + StatusChanged; `{id}` (`src/items.ts`). `owner` ad, e-posta, iam id ya da agent adı; referans yazılır (`src/people-refs.ts`), bilinmeyen 400 `unknown_person` | Bearer + org, owner/admin/member |
| `PUT /items/:id` | aynı alanlar (dönem ve birim hariç): Edited, sahip ya da durum değiştiyse Assigned / StatusChanged; durum geçişi akış tablosundan (`domain/workflow.ts`): bekleyen iş 409 `waiting`, kapatma sahip/lider/yönetici, yeniden açma yönetici | Bearer + org, owner/admin/member |
| `GET /people` | aktif org'un üyeleri (ad/e-posta iam'dan) ve davetleri (yalnız owner/admin'e) (`src/people.ts`) | Bearer + org |
| `POST /people/invitations` · `DELETE /people/invitations/:id` | `{email, role}`: davet / iptal; org-service'in uçları, kullanıcının token'ıyla | Bearer + org, owner/admin (org-service) |
| `PATCH /people/members/:userId` · `DELETE /people/members/:userId` | `{role}` / çıkar; son sahip korunur (org-service) | Bearer + org, owner/admin (org-service) |
| `GET /invitations` · `POST /invitations/:id/accept\|decline` | girenin kendi davetleri (e-postası iam'dan eşlenir) | Bearer |
| `GET /agents` · `POST /agents` | agent'lar (`AgentRegistered`; kimlik `ad@handle`, sahibi kaydeden kişi) ve iam agent token'ları / kayıt `{name, unit?, kind?, description?}` (`src/agents.ts`) | Bearer + org; üye kendininkiler, owner/admin herkesinkiler |
| `POST /agents/:name/tokens` · `DELETE /agents/:name/tokens/:id` | iam `agent` token'ı (`org_id`, `metadata.agent`); secret yalnız yanıtta / iptal | Bearer + org, owner/admin |
| `GET /me/tokens` · `POST /me/tokens` · `DELETE /me/tokens/:id` | kişisel iam `cli` token'ları; POST aktif org'u bağlam yapar | Bearer (yalnız web oturumu) |
| `POST /` · `POST /mcp` | MCP (Streamable HTTP; #131: `initialize` bir oturum açar (`Mcp-Session-Id`, token'a bağlı, 30 dk boşta düşer), id'siz tekil istek oturumsuz yanıtlanır; #65: her hata JSON — tanınmayan `Mcp-Session-Id` 404 JSON-RPC -32001 "Session not found" alır ve istemci yeniden initialize eder, GET akışı 405, bilinmeyen yol `{error: not_found}`): `plan_overview`, `list_units`, `list_goals`, `list_items`, `get_item`, `create_item`, `update_item`; `create_items` (toplu + idempotency key), `link_items`/`unlink_items`, `number_items` (göç), `merge_person` (eski id → üye) (sahip/yönetici); agent `claim_item`, `report_progress`, `request_approval`, `ask`, `finish_item`; herkes `comment_item`, `add_evidence` (claim/progress/finish/comment/evidence isteğe bağlı `via`); insan `inbox`, `decide`, `answer`, `review_item`; kurulum (sahip/yönetici): `get_setup`, `add_year`, `add_line`/`update_line`, `add_unit`/`update_unit`, `add_goal`/`update_goal`; her araç REST'i aynı token'la çağırır (`src/mcp.ts`). Flect'te `https://<alan>/v1/mcp` | Bearer (JWT ya da `bwt_`) |
| `GET /events` | SSE canlı akış (`src/events.ts`): org'un olay günlüğünde her yeni olay için `event: change`, `id: <globalSeq>`, `data: {seq, type, stream}` bildirimi (payload ve aktör gitmez; istemci `plan.json`'ı yeniden okur), 25 sn'de `: ping`. foldbase'e tenant başına tek abonelik, günlüğün ucundan başlar (geçmiş oynatılmaz). Web `/app/events` ile oturum token'ıyla aktarır | Bearer + org (viewer dahil) |
| diğer her yol | 404 (token'sız 401: yüzey girişsiz görünmez) | Bearer |

## Kimlik (`@baseworks/auth` 1.1.0)
`requireAuth` realm'in auth-service'inin ES256 token'ını JWKS'ten doğrular (`AUTH_JWKS_URI`,
`AUTH_ISSUER`, `AUTH_AUDIENCE`). **`JWT_SECRET` verilmez**: HS256 paylaşılan secret'ı tutan herkes token
basabilir; API açılışta bunu reddeder. Web, oturum cookie'siyle auth'un `/token`'ından kısa ömürlü token
alır ve API'yi sunucu tarafından `Authorization: Bearer` ile çağırır; token tarayıcıya gitmez.
Token'da org ve rol yoktur (baseworks ADR-042): plan şimdilik service rolüyle okunur, kullanıcı başına
görünürlük org PDP ile gelecek. Testler kendi ES256 realm'ini kurar (`src/testing/realm.ts`).

## Org (`@baseworks/org` 2.2.1)
Token'da org yok. İstemci `X-Org-Id` gönderir (id, slug, kısa id); API onu `resolveOrgContext` ile
grubun org-service'ine (PDP) sorar, **kanonik org id'si foldbase tenant'ıdır**. `requireOrg`'dan iki fark:
service token kabul edilmez (orada üyelik bakılmıyor, W6) ve olmayan org da 403'tür (W8: 404/403 farkı
hangi org'ların var olduğunu sızdırır). Rol PDP'den: `viewer` yalnız L0/L1 + hedefleri görür
(`planForRole`); owner/admin/member bütün planı. Kullanıcı başına iş görünürlüğü, kimlikler iam'a
bağlanınca foldbase policy'leriyle gelecek.

## Ortam
| Değişken | Yerel | Dağıtım |
|---|---|---|
| `FOLDBASE_SERVICE_URL` | `http://127.0.0.1:3401` | `calls = ["foldbase"]` |
| `FOLDBASE_TENANT` | yalnız `just seed` (dev org id'si, `just dev-org` yazar) | — (tenant istek başına org) |
| `ORG_SERVICE_URL` | `http://127.0.0.1:3106` | `calls = ["org"]` (clave'in org-service'i) |
| `IAM_SERVICE_URL` | `http://127.0.0.1:3107` | `calls = ["iam"]` (agent/kişisel token'lar, `src/iam.ts`) |
| `AUTH_URL` · `CLAVE_API_AUTH_SECRET` | `http://127.0.0.1:3103` · `.env.local` | auth'un public adresi · `secrets` (clave-api'nin service kimliği; foldbase token'ı da bununla) |
| `AUTH_JWKS_URI` | `http://127.0.0.1:3103/.well-known/jwks.json` | auth'un public JWKS'i (`/v1/auth/.well-known/jwks.json`) |
| `AUTH_ISSUER` / `AUTH_AUDIENCE` | `http://localhost:3000` / `clave` | web'in public origin'i / `clave` |
| `APP_EXTENSIONS` · `APP_EXTENSIONS_REQUIRED` | — (eklenti yok: her kanca boş, limit yok) | yüklenecek modüller (virgülle) · adı geçen yüklenmezse api açılmaz |
| `ADMISSION_AUDIENCE` · `ADMISSION_CALLERS` | `clave-api` · `org-service` | org-service'in kabul çağrısının token'ı (`POST /admission`); `AUTH_JWKS_URI` yoksa uç kapalı |
| `PORT` | 3002 | Flect verir |

Token (baseworks ADR 0013): API foldbase token'ını auth-service'ten kendi kimliğiyle alır (`aud: foldbase`, ES256,
5 dakika, kendini yeniler; `src/foldbase.ts`, `foldbaseTokenSource`). auth'ta `AUTH_SERVICE_AUDIENCES=foldbase=…,clave-api`,
foldbase'te `FOLDBASE_JWKS_URI` + `FOLDBASE_JWT_ISSUER` gerekir. `FOLDBASE_JWT_SECRET` clave-api'ye verilmez: verilirse açılmaz.

## plan.json nasıl kurulur (`src/plan.ts`)
- Durum `clave_*` read model'lerinden; iş günlüğü (`journal`), agent log'u ve döngü çalışmaları tek bir
  olay okumasından (`/v1/events`, en fazla 10.000 olay — büyüyünce sayfalama).
- Sözleşme değerleri İngilizce (ADR-0011, `packages/schema/src/contract.ts`); olaydakiyle aynı, yalnız tip `periodic` → `ongoing`. Günlük satırları Türkçe metin.
- Dönem: `period` "2026/Q4" → `year` + `q`. Varsayılan takvim dışı dönemler sözleşmeye henüz
  sığmaz ve atlanır (ADR-0005'in sözleşme adımı).
- İş sırası = stream'in ilk olayının sırası (prototipin `#numaraları` bunu izler).

## Bilinen eksikler
- Kullanıcı başına iş görünürlüğü yok (member her işi görür): mock'ta sahipler görünen ad
  ("Priya N."), kullanıcı id'si değil. iam bağlanınca foldbase policy'leri `X-Auth-UID/Role` ile.
- Org açma/davet arayüzü yok; yerelde `just dev-org`.
- Paneldeki onay/durum değişiklikleri tarayıcıda kalır; komut endpoint'leri M2.
- `src/domain/state-machine.ts` hâlâ eski olay adlarını (`Assigned`, `Reviewed`…) döndürür; M2'de
  komut katmanıyla birlikte yeni adlara geçecek.
