FROM node:20-alpine
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/ ./packages/
COPY services/workers/ ./services/workers/

RUN pnpm install --frozen-lockfile

ENV NODE_ENV=production

WORKDIR /app/services/workers
CMD ["npx", "tsx", "src/cron-runner.ts"]
