FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
# Prefer npm ci when a lockfile is supplied; use pinned package.json versions otherwise.
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
COPY vite.config.js ./
COPY web ./web
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY api ./api
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
CMD ["node", "api/src/server.js"]
