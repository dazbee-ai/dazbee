# syntax=docker/dockerfile:1
# The sync server's image: Node runs the TypeScript sources. Node strips types only outside
# node_modules, so the image keeps the workspace's layout, where pnpm links each @dazbee package to packages/*/src.
# Build from the repo's root: docker build -f apps/sync/Dockerfile --build-arg BUILD_ID=<commit> .

FROM node:26.13.0-slim AS base
WORKDIR /repo

FROM base AS pnpm
COPY package.json ./
RUN --mount=type=cache,id=npm,target=/root/.npm,sharing=locked \
    npm install -g "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"

# The workspace's manifests and lockfile, so the install below is rebuilt only when one of them changes.
FROM pnpm AS install
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --parents apps/*/package.json packages/*/package.json tests/*/package.json tools/*/package.json ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --prod --store-dir /pnpm/store --filter @dazbee/sync...

FROM base
LABEL org.opencontainers.image.source=https://github.com/dazbee-ai/dazbee
COPY --from=install /repo ./
# Only the workspace packages the sync server depends on, so unrelated edits never change its layers.
COPY --parents \
  packages/db \
  packages/doc \
  packages/fonts \
  packages/schema \
  packages/sync-token \
  ./
COPY apps/sync apps/sync
ENV NODE_ENV=production SYNC_PORT=1234
EXPOSE 1234
USER node
HEALTHCHECK --interval=30s --start-period=60s --start-interval=1s --timeout=3s --retries=3 \
  CMD ["node", "-e", "fetch('http://localhost:1234').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/sync/src/main.ts"]
# The commit this image is built from. Last, so a new commit rebuilds only this.
ARG BUILD_ID=dev
ENV BUILD_ID=$BUILD_ID
