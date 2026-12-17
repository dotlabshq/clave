# clave-api — tek dosyalık esbuild bundle. Build context: REPO KÖKÜ
#   docker build --platform linux/amd64 -f apps/api/Dockerfile -t ghcr.io/dotlabshq/clave-api:<tag> .
# İmaja yalnız bundle ve mock veri (DEMO_MODE için) girer; secret yok, ortam Flect [vars]'tan.

FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /repo
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/api/package.json ./apps/api/
COPY packages/schema/package.json ./packages/schema/
RUN pnpm install --frozen-lockfile --filter @clave/api...
COPY packages/schema/src ./packages/schema/src
COPY apps/api ./apps/api
RUN pnpm --filter @clave/api build

FROM node:22-alpine
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/api/dist/main.js ./main.js
COPY --chown=node:node data/plan.mock.json ./data/plan.mock.json
ENV NODE_ENV=production \
    PORT=3002 \
    PLAN_MOCK_PATH=/app/data/plan.mock.json
USER node
EXPOSE 3002
CMD ["node", "main.js"]
