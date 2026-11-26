# App Next.js (horas-ufsj), mail-worker e backup/restore — mesmo código, targets
# diferentes. O worker de IA tem sua própria imagem em worker-ia/.
#
# Runtime e gerenciador de pacotes: Bun (instalação, build e execução).
# `bun --bun` força o runtime do Bun também nos CLIs (next, prisma), que por
# padrão procurariam o Node pelo shebang — a imagem não tem Node.
ARG BUN_IMAGE=oven/bun:1.4.2-alpine

# Estágio 1: dependências (inclui devDependencies: prisma CLI, tipos, build)
FROM ${BUN_IMAGE} AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY prisma ./prisma
COPY prisma.config.ts ./
# O postinstall roda `prisma generate`, que precisa do schema já copiado
RUN bun install --frozen-lockfile

# Estágio 2: build. Também é a imagem do serviço `migrate`
# (tem prisma CLI + prisma.config.ts + prisma/migrations + scripts/).
FROM ${BUN_IMAGE} AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# script "build" = prisma generate && next build
RUN bun --bun run build && bun run build:workers

# Dependências só de produção para os workers (sem devDependencies).
# --ignore-scripts: o client do Prisma já foi gerado no builder e é copiado.
FROM ${BUN_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

# Base dos workers: dependências de produção + Prisma Client gerado + bundles.
FROM ${BUN_IMAGE} AS worker-base
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S -g 1001 app && adduser -S -u 1001 -G app app
COPY --from=prod-deps --chown=app:app /app/node_modules ./node_modules
# Prisma Client gerado a partir do schema (sobrescreve o pacote sem geração)
COPY --from=builder --chown=app:app /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder --chown=app:app /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=app:app /app/dist ./dist
COPY --chown=app:app package.json ./

# mail-worker: envio SMTP, e-mails agendados e leitura IMAP (sem HTTP).
FROM worker-base AS mail-worker
USER app
# react-server: os serviços compartilhados importam "server-only", que só é
# um import vazio nessa condição. SIGTERM é tratado (encerra após os jobs).
CMD ["bun", "--conditions=react-server", "dist/workers/mail-worker.js"]

# backup: dump diário do Postgres + restauração. pg_dump/pg_restore precisam
# ser da mesma versão do servidor (postgres:16 no compose).
FROM worker-base AS backup
RUN apk add --no-cache postgresql16-client \
 && mkdir -p /backups && chown app:app /backups
USER app
CMD ["bun", "--conditions=react-server", "dist/workers/backup-worker.js"]

# Runtime mínimo (servidor standalone do Next)
FROM ${BUN_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000
CMD ["bun", "server.js"]
