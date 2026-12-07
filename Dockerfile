FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY server/package*.json ./server/
RUN cd server && npm ci
COPY web/package*.json ./web/
RUN cd web && npm ci

COPY server/ ./server/
COPY web/ ./web/
RUN cd web && npm run build
RUN cd server && npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    DEMO_ONLY=1 \
    JIMATKU_DB_PATH=/data/jimatku.sqlite \
    JIMATKU_UPLOAD_DIR=/data/uploads
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/server/node_modules ./server/node_modules
COPY --from=build /app/server/dist ./server/dist
# Policy extraction reads these type definitions to construct its AI prompt.
COPY --from=build /app/server/src/config/policyTypes.ts ./server/src/config/policyTypes.ts
COPY --from=build /app/web/dist ./web/dist
COPY config/ ./config/
# Fills a new Demo profile with sample receipts, accounts and transactions (reads the examples in web/dist).
COPY scripts/seed-demo-data.mjs ./scripts/seed-demo-data.mjs
EXPOSE 4000
CMD ["node", "server/dist/index.js"]
