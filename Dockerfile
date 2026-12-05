# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY assets ./assets
COPY structures ./structures
COPY public ./public
RUN npm run build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    ACCOUNT_STORE=/data/accounts.json \
    ROOM_STORE=/data/rooms.json \
    GAIA_AI_STORE=/data/ai
WORKDIR /app
# The backend uses Node built-ins and native TypeScript stripping; React is bundled.
COPY package.json ./
COPY server ./server
COPY src ./src
COPY scripts/accounts-admin.ts ./scripts/accounts-admin.ts
COPY --from=build /app/dist ./dist
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3001
STOPSIGNAL SIGTERM
CMD ["node", "--experimental-strip-types", "server/index.ts"]
