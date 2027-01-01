FROM oven/bun:1.4.5-slim AS dependencies
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production \
    && rm -rf /root/.bun/install/cache

FROM node:24-bookworm-slim AS build
COPY --from=dependencies /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM dependencies
ENV NODE_ENV=production PORT=3000
COPY --from=build /app/dist dist
COPY server server
COPY shared shared
COPY src/domain src/domain
COPY src/storage/validate.ts src/storage/validate.ts
USER bun
EXPOSE 3000
CMD ["bun", "run", "start"]
