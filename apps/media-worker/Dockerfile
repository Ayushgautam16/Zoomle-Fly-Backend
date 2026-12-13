FROM node:22-alpine AS base
RUN apk add --no-cache ffmpeg && corepack enable && corepack prepare pnpm@12.29.0 --activate
WORKDIR /app

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile || pnpm install
RUN pnpm --filter @zoomle/media-worker... build

FROM node:22-alpine AS runner
RUN apk add --no-cache ffmpeg && addgroup -S zoomle && adduser -S zoomle -G zoomle
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=zoomle:zoomle /app /app
USER zoomle
CMD ["node", "apps/media-worker/dist/main.js"]
