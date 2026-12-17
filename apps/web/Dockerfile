# clave-web — Next.js (standalone). Build context: REPO KÖKÜ
#   docker build --platform linux/amd64 -f apps/web/Dockerfile -t ghcr.io/dotlabshq/clave-web:<tag> .
#
# Prototip (prebuild ile generated/) ve mock veri (data/) imaja girer.
# DATA_MODE / API_URL çalışma zamanında okunur (flect.toml [vars]); yeniden build gerekmez.

FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /repo

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/web/package.json ./apps/web/
RUN pnpm install --frozen-lockfile --filter @clave/web...

COPY prototype/plan-map.html ./prototype/
COPY apps/web ./apps/web
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @clave/web build

FROM node:22-alpine
WORKDIR /app
# Standalone çıktı workspace düzenini korur: sunucu apps/web/server.js, statikler yanında.
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
# public/ (site fonts) standalone çıktıya girmez; yanına kopyalanır.
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
COPY --chown=node:node data/plan.mock.json ./data/plan.mock.json

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATA_MODE=mock
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
