# syntax=docker/dockerfile:1

# Production image for Fluffyland 1v1 Online Race WebSocket Hub
# - Default (BUILD_STATIC=false): tiny WS-only hub (only installs `ws`) to pair with Vercel / Cloudflare Pages
# - Full-stack (BUILD_STATIC=true): builds dist/ and serves both the static app and /ws-room on one port

ARG NODE_VERSION=24
ARG BUILD_STATIC=false

FROM node:${NODE_VERSION}-alpine AS builder
ARG BUILD_STATIC
WORKDIR /app

RUN corepack enable

# Fast path for WS-only mode: install only `ws` before copying full package.json
RUN if [ "$BUILD_STATIC" != "true" ]; then \
      npm install --no-package-lock --no-audit --no-fund ws@^8.23.1; \
    fi

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server ./server
COPY scripts/start-online-server.mjs ./scripts/start-online-server.mjs

RUN if [ "$BUILD_STATIC" = "true" ]; then \
      pnpm install --frozen-lockfile; \
    fi

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src

RUN if [ "$BUILD_STATIC" = "true" ]; then \
      pnpm build; \
    else \
      mkdir -p dist; \
    fi

FROM node:${NODE_VERSION}-alpine AS runtime
ARG BUILD_STATIC
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4173
ENV SERVE_STATIC=${BUILD_STATIC}

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/server ./server
COPY --from=builder /app/scripts/start-online-server.mjs ./scripts/start-online-server.mjs
COPY --from=builder /app/dist ./dist

EXPOSE 4173

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/healthz >/dev/null 2>&1 || exit 1

CMD ["node", "scripts/start-online-server.mjs"]
