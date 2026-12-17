# .env.local (git'e girmez) her tarife ortam değişkeni olarak yüklenir; `just dev-secrets` üretir.
set dotenv-load := true
set dotenv-filename := ".env.local"

compose := "docker compose --env-file .env.local -f infra/docker-compose.yml"

default:
    @just --list

# prototipi aç
proto:
    npx --yes serve prototype

# mock plan.json üret
mock:
    node tools/summarize/src/cli.mjs --mock data/plan.mock.json --out prototype/plan.json

# yerel secret'ları .env.local'e bir kez yaz (var olanlara dokunmaz)
dev-secrets:
    #!/usr/bin/env bash
    set -euo pipefail
    f=.env.local; touch "$f"; chmod 600 "$f"
    has() { grep -q "^$1=." "$f"; }
    put() { has "$1" || { echo "$1=$2" >> "$f"; echo "  + $1"; }; }
    put FOLDBASE_JWT_SECRET "$(openssl rand -base64 32 | tr -d '\n')"
    put AUTH_SESSION_SECRET "$(openssl rand -base64 32 | tr -d '\n')"
    put AUTH_SIGNING_KEY "$(openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 2>/dev/null | base64 | tr -d '\n')"
    put AUTH_DEV_USER admin
    put AUTH_DEV_PASSWORD "$(openssl rand -base64 12 | tr -d '/+=\n')"
    put AUTH_SERVICE_URL http://127.0.0.1:3103
    put AUTH_ORIGIN http://127.0.0.1:3103
    put FOLDBASE_SERVICE_URL http://127.0.0.1:3401
    put FOLDBASE_TENANT dev
    put API_URL http://127.0.0.1:3002
    put AUTH_JWKS_URI http://127.0.0.1:3103/.well-known/jwks.json
    put AUTH_ISSUER http://localhost:3000
    put AUTH_AUDIENCE clave
    put ORG_SERVICE_URL http://127.0.0.1:3106
    # org-service'in foldbase token'ı: HS256 service, süresiz — yalnız yerel (Flect'te secret).
    put ORG_FOLDBASE_TOKEN "$(node -e 'const c=require("crypto"),s=process.argv[1],b=o=>Buffer.from(JSON.stringify(o)).toString("base64url"),h=b({alg:"HS256",typ:"JWT"}),p=b({sub:"org-service",type:"service"});console.log(h+"."+p+"."+c.createHmac("sha256",s).update(h+"."+p).digest("base64url"))' "$(grep ^FOLDBASE_JWT_SECRET= "$f" | cut -d= -f2-)")"
    put DATA_MODE live
    # iam-service'in foldbase token'ı (sub iam-service) ve clave-api'nin auth client secret'ı.
    put IAM_FOLDBASE_TOKEN "$(node -e 'const c=require("crypto"),s=process.argv[1],b=o=>Buffer.from(JSON.stringify(o)).toString("base64url"),h=b({alg:"HS256",typ:"JWT"}),p=b({sub:"iam-service",type:"service"});console.log(h+"."+p+"."+c.createHmac("sha256",s).update(h+"."+p).digest("base64url"))' "$(grep ^FOLDBASE_JWT_SECRET= "$f" | cut -d= -f2-)")"
    put CLAVE_API_AUTH_SECRET "$(openssl rand -base64 32 | tr -d '/+=\n')"
    put IAM_SERVICE_URL http://127.0.0.1:3107
    put AUTH_URL http://127.0.0.1:3103
    put DEMO_MODE 1
    echo "dev-secrets: $f hazır (giriş: $(grep ^AUTH_DEV_USER= "$f" | cut -d= -f2) / AUTH_DEV_PASSWORD)"

# yerel foldbase (:3401) + auth-service (:3103), arka planda
infra:
    {{compose}} up -d --wait
    @echo "foldbase  http://127.0.0.1:3401/healthz"
    @echo "auth      http://127.0.0.1:3103/healthz  (dev login, ES256)"
    @echo "org       http://127.0.0.1:3106/healthz  (org'lar, roller, PDP)"
    @echo "iam       http://127.0.0.1:3107/healthz  (kişiler, bwt_ token'ları)"

# yerel altyapıyı durdur (veri foldbase-data volume'unda kalır)
# + ikinci dev kullanıcısı (ayse, :3113): iki kişilik e2e (davetler)
infra-e2e:
    {{compose}} --profile e2e up -d --wait

infra-down:
    {{compose}} --profile e2e down

# dev kullanıcısına (admin) org aç: auth'a dev formuyla girer, org-service'te org'u kurar (varsa
# yeniden kullanır), seed'in tenant'ını org'un kanonik id'si yapar. Sonra `just seed`.
dev-org slug="dotlabs" name="dotlabs":
    #!/usr/bin/env bash
    set -euo pipefail
    jar=$(mktemp); trap 'rm -f "$jar"' EXIT
    curl -sf -c "$jar" -o /dev/null --data-urlencode "username=$AUTH_DEV_USER" --data-urlencode "password=$AUTH_DEV_PASSWORD" \
      --data-urlencode "returnTo=/" http://127.0.0.1:3103/login
    token=$(curl -sf -b "$jar" http://127.0.0.1:3103/token | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
    org() { curl -sf -H "authorization: Bearer $token" -H 'content-type: application/json' "$@"; }
    id=$(org "$ORG_SERVICE_URL/orgs" | node -pe 'const o=JSON.parse(require("fs").readFileSync(0)).orgs.find(o=>o.slug==="{{slug}}"); o ? o.id : ""')
    if [ -z "$id" ]; then
      id=$(org -X POST "$ORG_SERVICE_URL/orgs" -d '{"name":"{{name}}","slug":"{{slug}}"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).org.id')
      echo "dev-org: {{slug}} oluşturuldu ($id), $AUTH_DEV_USER owner"
    else
      echo "dev-org: {{slug}} zaten var ($id)"
    fi
    sed -i '' "s/^FOLDBASE_TENANT=.*/FOLDBASE_TENANT=$id/" .env.local
    echo "dev-org: seed tenant'ı = $id  (just seed)"

# yerel foldbase verisini SİLER (volume) ve altyapıyı yeniden kurar; sonra `just seed`
infra-reset:
    {{compose}} down -v
    {{compose}} up -d --wait

# yerel altyapı logları
infra-logs service="":
    {{compose}} logs -f --tail 50 {{service}}

# ── Kasım 2026 realm'i, yerel prova (#169/#171): infra/realm/ (tek gateway origin'i http://localhost:4881).
# Eski yerel altyapının yanında durur (proje adı clave-realm, ayrı portlar ve volume). Önce: infra/realm/secrets.sh
# just .env.local'i ortama yükler ve compose ortamdaki değişkeni --env-file'a tercih eder: realm'in .env'i
# önce kaynaklanır ki aynı adlı sırlar (FOLDBASE_JWT_SECRET, AUTH_*, CLAVE_API_AUTH_SECRET) realm'inki olsun.
realm := "set -a && . infra/realm/.env && set +a && docker compose --env-file infra/realm/.env -f infra/realm/docker-compose.yml"

realm-up:
    {{realm}} up -d --wait
    @echo "gateway   http://localhost:4881  (site /, panel /app, sign-in /auth/login, org /org, account /account)"

realm-down:
    {{realm}} down

# realm verisini SİLER (volume)
realm-reset:
    {{realm}} down -v

realm-logs service="":
    {{realm}} logs -f --tail 50 {{service}}

# clave-api realm modunda :3022 (gateway /v1/mcp'yi buraya yollar); servisler realm'in host portlarında
realm-api:
    #!/usr/bin/env bash
    set -euo pipefail
    set -a; source infra/realm/.env; set +a
    export PORT=3022 FOLDBASE_SERVICE_URL=http://127.0.0.1:3601 \
      ORG_SERVICE_URL=http://127.0.0.1:3606 IAM_SERVICE_URL=http://127.0.0.1:3607 AUTH_URL=http://127.0.0.1:3603/api \
      AUTH_JWKS_URI=http://127.0.0.1:3603/api/.well-known/jwks.json AUTH_ISSUER="$CLAVE_ORIGIN" AUTH_AUDIENCE=clave \
      MCP_PUBLIC_URL="$CLAVE_ORIGIN/v1/mcp" MCP_AGENTS="${MCP_AGENTS:-1}"
    # FOLDBASE_JWT_SECRET realm foldbase'inin (ADR 0013 adım 6'ya kadar); clave-api onu tutmaz, verilirse açılmaz
    unset FOLDBASE_TENANT FOLDBASE_JWT_SECRET DEMO_MODE
    # APP_EXTENSIONS: eklenti modülleri (ör. barındırılan servisin faturalaması); boş: yok.
    pnpm -F @clave/api dev

# apps/api e2e testleri yerel realm'e karşı (#174): `just realm-up` ve iki kişilik testler için
# `docker compose ... --profile e2e up -d auth2` (ayse). Agent'lar gerçek OAuth + exchange ile (src/testing/agents.ts).
realm-test *args:
    #!/usr/bin/env bash
    set -euo pipefail
    set -a; source infra/realm/.env; set +a
    export FOLDBASE_SERVICE_URL=http://127.0.0.1:3601 \
      ORG_SERVICE_URL=http://127.0.0.1:3606 IAM_SERVICE_URL=http://127.0.0.1:3607 AUTH_URL=http://127.0.0.1:3603/api \
      AUTH_JWKS_URI=http://127.0.0.1:3603/api/.well-known/jwks.json AUTH_ISSUER="$CLAVE_ORIGIN" AUTH_AUDIENCE=clave \
      AUTH_ORIGIN=http://127.0.0.1:3603 MCP_PUBLIC_URL="$CLAVE_ORIGIN/v1/mcp"
    # FOLDBASE_JWT_SECRET realm foldbase'inin (ADR 0013 adım 6'ya kadar); clave-api onu tutmaz, verilirse açılmaz
    unset FOLDBASE_TENANT FOLDBASE_JWT_SECRET DEMO_MODE
    pnpm -F @clave/api exec vitest run {{args}}

# clave-web realm modunda :3020 (gateway / buraya yollar; /v1/auth'u gateway karşılar, rewrite yok)
realm-web:
    #!/usr/bin/env bash
    set -euo pipefail
    set -a; source infra/realm/.env; set +a
    export PORT=3020 API_URL=http://127.0.0.1:3022 AUTH_SERVICE_URL=http://127.0.0.1:3603/api DATA_MODE=live REALM_PAGES=1
    unset AUTH_ORIGIN DEMO_MODE
    pnpm -F @clave/web dev

# clave-api — http://127.0.0.1:3002 (/healthz, /plan.json); açılışta projeksiyon + policy kaydı
api:
    pnpm -F @clave/api dev

# data/plan.mock.json → foldbase olayları (tenant doluysa bir şey yazmaz)
seed:
    pnpm -F @clave/api seed

# Next.js — http://localhost:3000 (landing), /app (giriş gerekli)
web:
    pnpm -F @clave/web dev

# docs referansı: apps/api'nin MCP araçları ve route'ları + docs/reference/*.json → apps/web/content/reference.json
docs:
    apps/api/node_modules/.bin/tsx tools/docs/gen.mts

# referans koddan geride mi (araç, parametre, route ya da hata kodu metinsiz/fazla) — değişiklikten sonra çalıştır
docs-check:
    apps/api/node_modules/.bin/tsx tools/docs/gen.mts --check

# ortak plugin içeriğini (plugins/shared) tüm platformlara kopyala
plugins-build:
    node plugins/build.mjs

# platform plugin klasörleri plugins/shared ile güncel mi
plugins-check:
    node plugins/build.mjs --check

# linux/amd64 imaj (Flect)
web-image tag="0.1.0":
    docker build --platform linux/amd64 -f apps/web/Dockerfile -t ghcr.io/dotlabshq/clave-web:{{tag}} .

web-release tag="0.1.0": (web-image tag)
    docker push ghcr.io/dotlabshq/clave-web:{{tag}}

# clave-api linux/amd64 imaj (Flect)
api-image tag="0.2.0":
    docker build --platform linux/amd64 -f apps/api/Dockerfile -t ghcr.io/dotlabshq/clave-api:{{tag}} .

api-release tag="0.2.0": (api-image tag)
    docker push ghcr.io/dotlabshq/clave-api:{{tag}}

# packages/schema: birim + gerçek foldbase'e karşı entegrasyon (just infra açık olmalı)
schema-test:
    pnpm -F @clave/schema test

# apps/api: plan.json kabul testi (mock → seed → foldbase → plan, mock'la aynı)
api-test:
    pnpm -F @clave/api test

test:
    pnpm typecheck && pnpm test
