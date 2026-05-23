FROM node:26-alpine
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/ ./packages/
COPY services/api/ ./services/api/
COPY apps/platform/ ./apps/platform/

RUN pnpm install --frozen-lockfile

WORKDIR /app/apps/platform
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx next build

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
EXPOSE 3000

CMD ["npx", "next", "start"]
