# syntax=docker/dockerfile:1

FROM oven/bun:1-slim AS base
WORKDIR /app

FROM base AS deps
COPY package.json ./
RUN bun install

FROM deps AS builder
COPY . .
RUN bun run build

FROM base AS prod-deps
COPY package.json ./
RUN bun install --production

FROM oven/bun:1-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=prod-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=builder --chown=bun:bun /app/dist ./dist
COPY --from=builder --chown=bun:bun /app/drizzle ./drizzle
COPY --from=builder --chown=bun:bun /app/package.json ./package.json

USER bun
EXPOSE 3000

CMD ["bun", "dist/main.js"]
