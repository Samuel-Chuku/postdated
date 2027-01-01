# Postdated services: the guardian and the demo admin API. Build from the repo root:
#   docker compose -f packages/services/compose.yml up --build
FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/services/package.json packages/services/
COPY packages/bindings/cheque/package.json packages/bindings/cheque/
COPY packages/bindings/pool/package.json packages/bindings/pool/
COPY packages/bindings/tap/package.json packages/bindings/tap/
COPY packages/bindings/batch/package.json packages/bindings/batch/
COPY packages/bindings/tab/package.json packages/bindings/tab/
COPY packages/bindings/allowance/package.json packages/bindings/allowance/
COPY packages/bindings/venue/package.json packages/bindings/venue/
RUN pnpm install --frozen-lockfile --filter @postdated/services...
COPY packages/sdk packages/sdk
COPY packages/bindings packages/bindings
COPY packages/services packages/services
RUN pnpm --filter @postdated/services build

# The bundle carries its dependencies, so the runtime is node and two files.
FROM node:22-slim
WORKDIR /app
COPY --from=build /repo/packages/services/dist/main.mjs ./main.mjs
COPY deployments/testnet.json ./deployments/testnet.json
ENV NODE_ENV=production DEPLOYMENTS_FILE=/app/deployments/testnet.json PORT=8787
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "main.mjs"]
