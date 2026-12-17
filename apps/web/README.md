# apps/web — Next.js 15

Prototipin (`prototype/plan-map.html`) Next.js kabuğu. Prototip M3'e kadar UI'ın canlı
spesifikasyonu olduğu için web onu **kopyalamaz**: `scripts/sync-prototype.mjs` her `dev`/`build`
öncesi CSS'i, işaretlemeyi ve davranışı `generated/`'a çıkarır (git'e girmez). Görünümler M3'te
React bileşenlerine bölünecek.

## Sayfalar

| Yol | Ne | Erişim |
|---|---|---|
| `/` | `/app`'e yönlendirir (barındırılan servis bunun yerine kendi tanıtım sayfasını koyar) | herkese açık |
| `/docs/*` | Docs: `content/docs/*.md` + `content/reference.json`'dan MCP/REST referansı; build'de statik | herkese açık |
| `/llms.txt` · `/llms-full.txt` · `/docs/reference.json` | Agent'lar için aynı docs, düz metin / JSON | herkese açık |
| `/app` | Panel (plan haritası), aktif org'un planı | giriş gerekli; yoksa `/v1/auth/login?returnTo=/app` |
| `/app/org?ref=<slug>` | org değiştir (HttpOnly tercih cookie'si `clave_org`) | giriş gerekli |
| `/app/new` | yeni org formu (ad; DEMO_MODE'da "örnek planla doldur") → `POST /app/orgs` | giriş gerekli |
| `/app/settings/x/<eklenti>/…` | bir eklentinin ucu (`/whoami` menüsünden); cevap `{url}` ise oraya gider | giriş gerekli |
| `/v1/auth/*` | auth-service (`@baseworks/auth`, ES256) | prod: Traefik, yerel: Next rewrite (`AUTH_ORIGIN`) |
| `/v1/mcp[/*]` | clave-api (MCP ve REST): `app/v1/mcp/[[...path]]/route.ts` iç ağdan geçirir, api ulaşılamazsa JSON-RPC 503 + `Retry-After` (#65). Prod'da Traefik normalde doğrudan api'ye yönlendirir; bu yol yalnız api düşükken (deploy) devreye girer | `API_SERVICE_URL`, yerel `API_URL` |
| `/healthz` | health check | herkese açık |

Giriş: yerelde auth-service **dev modu** (kullanıcı/şifre formu), üretimde OIDC sağlayıcısıyla (`AUTH_DEV_MODE=0`, `OIDC_*`).
Oturum auth'un HttpOnly `oidc_session` cookie'sinde; web onu çözmez, sunucu tarafında
`AUTH_SERVICE_URL/session`'a sorar (`lib/session.ts`). API'yi sunucu tarafından, auth'un `/token`'ından
aldığı kısa ömürlü token ve aktif org (`X-Org-Id`) ile çağırır; token tarayıcıya gitmez.
Org listesi API'den (`/orgs`); seçim yalnız tercih, yetki API'de PDP'den geçer (`lib/orgs.ts`).
Org yoksa panel org oluşturma formunu, org'un planı boşsa boş durum gösterir.
Route handler'lar göreli yönlendirir (`lib/http.ts`): standalone sunucu 0.0.0.0'da dinler, `req.url`'den
kurulan mutlak adres tarayıcıyı `http://0.0.0.0:3000`'e gönderirdi.

```bash
just dev-secrets         # .env.local: foldbase + auth secret'ları, dev şifresi (bir kez)
just infra               # foldbase :3401 + auth-service :3103 (docker)
just web                 # http://localhost:3000
just web-image 0.1.0     # linux/amd64 imaj (repo kökünden build)
just web-release 0.1.0   # + ghcr push
```

Site (`app/(site)`, `lang=en`) ve panel (`app/(panel)`, `lang=tr`, prototip CSS'i) ayrı root layout'lar; URL'ler aynı.

## Veri

`lib/data.ts` tek giriş noktası; sunucu tarafında, her istekte okunur.

| `DATA_MODE` | Kaynak |
|---|---|
| `mock` (varsayılan) | `data/plan.mock.json` (`PLAN_MOCK_PATH` ile değiştirilebilir) |
| `live` | `${API_URL}/plan.json` (apps/api, Faz 3) |

Değişkenler çalışma zamanında okunur; değişince yeniden build gerekmez.

## Dağıtım

- `GET /healthz` → `{ok, service, data}`.
- Eklentilerin menüsü panelde: `status` öğesi üst çubukta rozet, `settings` öğesi Ayarlar'da bağlantı (`lib/extensions.ts`).
- `LEGAL_TERMS_URL`, `LEGAL_PRIVACY_URL`: org açarken ve daveti kabul ederken gösterilen bağlantılar (yoksa gösterilmez).
- Self-host: `selfhost/` (kökte).

## Kurallar
- `:root` token sistemi ve iki tema aynen; UI kütüphanesi yok.
- Davranış değişikliği önce prototipte yapılır, `sync` web'e taşır.
- Rol: `viewer` yalnızca L0/L1 + hedefler (Faz 6).
