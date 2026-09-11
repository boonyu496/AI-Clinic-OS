# syntax=docker/dockerfile:1
# Synthetic cloud-test image for Integration. Not a production hardening baseline.
FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY services ./services
COPY packages ./packages
COPY apps ./apps
RUN corepack pnpm install --frozen-lockfile --filter @ai-clinic/integration...
RUN corepack pnpm --filter @ai-clinic/integration run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ENV INTEGRATION_HOST=0.0.0.0
ENV INTEGRATION_PORT=3001
COPY --from=build /src/node_modules ./node_modules
COPY --from=build /src/package.json ./package.json
COPY --from=build /src/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=build /src/services/integration ./services/integration
COPY infra/docker/cloud-test/seed-cloud-test-practitioner.mjs ./seed-cloud-test-practitioner.mjs
WORKDIR /app/services/integration
EXPOSE 3001
CMD ["sh", "-c", "node dist/database/migrate.js && node dist/server.js"]
