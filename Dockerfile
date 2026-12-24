# ---- Stage 1: Build web client ----
FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json bun.lock* ./
RUN npm install --no-audit --no-fund

COPY tsconfig.json vite.config.ts index.html metadata.json ./
COPY shared ./shared
COPY src ./src
COPY public ./public
COPY server ./server
COPY server.ts ./

RUN npm run build

# ---- Stage 2: Production Node + Express + WebSocket runtime ----
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/shared ./shared
COPY --from=builder /app/server ./server
COPY --from=builder /app/server.ts ./server.ts

RUN mkdir -p /app/.data && chown -R node:node /app/.data
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
