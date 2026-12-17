# The workbench server in a container. Use it through compose.yaml at the repo root
# (`docker compose up`), which mounts your Claude login, data and projects; see docs/running.md.

FROM node:24-bookworm-slim AS build
# better-sqlite3 and node-pty fall back to compiling when no prebuilt binary fits.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages packages
RUN pnpm build
# Only what the server needs at run time (it runs its TypeScript directly).
RUN rm -rf node_modules packages/*/node_modules && CI=true pnpm install --frozen-lockfile --prod

FROM node:24-bookworm-slim
# What sessions and terminals expect to find: git and gh for repos and PRs, ssh for git remotes.
RUN apt-get update && apt-get install -y --no-install-recommends \
    bash ca-certificates git gh less openssh-client procps tini \
  && rm -rf /var/lib/apt/lists/* \
  && userdel --remove node
COPY --from=build /app /app
COPY docker/entrypoint.sh /usr/local/bin/iw-entrypoint
# IW_CONTAINER makes a loopback "host" listen on the container's interfaces (see listenHost).
ENV IW_CONTAINER=1 SHELL=/bin/bash NODE_ENV=production
EXPOSE 4317
ENTRYPOINT ["tini", "--", "iw-entrypoint"]
