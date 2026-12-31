FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* tsconfig.base.json ./
COPY packages/config/package.json packages/config/
COPY packages/contracts/package.json packages/contracts/
COPY packages/database/package.json packages/database/
COPY packages/logger/package.json packages/logger/
COPY packages/providers/package.json packages/providers/
COPY packages/security/package.json packages/security/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile || pnpm install

FROM deps AS build
COPY packages/ packages/
COPY apps/api/ apps/api/
RUN pnpm --filter @zoomle/database build && pnpm --filter @zoomle/api... build

FROM node:22-alpine AS runner
RUN addgroup -S zoomle && adduser -S zoomle -G zoomle
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=zoomle:zoomle /app /app
USER zoomle
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://localhost:4000/api/v1/health/live || exit 1
CMD ["node", "apps/api/dist/main.js"]
