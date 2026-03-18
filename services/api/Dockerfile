FROM node:20-alpine
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/ ./packages/
COPY services/api/ ./services/api/

RUN pnpm install --frozen-lockfile

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

WORKDIR /app/services/api
CMD ["npx", "tsx", "src/server.ts"]
