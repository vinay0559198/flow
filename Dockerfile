FROM node:22-bookworm-slim AS ui
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=ui /app/node_modules ./node_modules
COPY --from=ui /app/dist ./dist
COPY server ./server
COPY package.json ./
USER node
CMD ["node", "server/index.js"]
