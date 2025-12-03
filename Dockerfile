FROM node:20-bookworm-slim AS builder

WORKDIR /app

COPY package*.json tsconfig*.json ./
COPY prisma ./prisma
RUN npm ci

COPY src ./src
COPY scripts ./scripts
RUN npx prisma generate && npm run build

FROM node:20-bookworm-slim AS runtime

WORKDIR /app

COPY --from=builder /app/package*.json ./
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm ci --only=production && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

EXPOSE 8080
ENV NODE_ENV=production

CMD ["node", "dist/main.js"]
