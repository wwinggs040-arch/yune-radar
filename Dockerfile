# ── Етап збірки ────────────────────────────────────────────────
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build

# ── Рантайм ────────────────────────────────────────────────────
# server.js використовує лише вбудовані модулі Node.js, тому node_modules
# у фінальний образ не потрібні.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787

COPY --from=build /app/server.js ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./

EXPOSE 8787
CMD ["node", "server.js"]
