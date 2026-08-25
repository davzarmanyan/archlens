# syntax=docker/dockerfile:1
FROM node:20-alpine AS deps
WORKDIR /app
COPY packages/api/package.json ./
RUN npm install --omit=dev

FROM node:20-alpine AS builder
WORKDIR /app
COPY packages/api/package.json ./
RUN npm install
COPY packages/api/src ./src
COPY packages/api/tsconfig.json ./
COPY tsconfig.base.json ../tsconfig.base.json
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
EXPOSE 3001
CMD ["node", "dist/index.js"]
