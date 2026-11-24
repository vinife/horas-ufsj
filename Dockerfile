# App Next.js (horas-ufsj). O worker de IA tem sua própria imagem em worker-ia/.

# Instalação com Bun (gerenciador do projeto; bun.lock é o lockfile de verdade),
# execução com Node (Next/Prisma). O binário do Bun vem da imagem oficial.
FROM oven/bun:1.4.2-alpine AS bun

# Estágio 1: dependências (inclui devDependencies: prisma CLI, tipos, build)
FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
COPY prisma ./prisma
COPY prisma.config.ts ./
# O postinstall roda `prisma generate`, que precisa do schema já copiado
RUN bun install --frozen-lockfile

# Estágio 2: build. Também é a imagem do serviço `migrate`
# (tem prisma CLI + prisma.config.ts + prisma/migrations).
FROM node:22-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# script "build" = prisma generate && next build
RUN bun run build

# Estágio 3: runtime mínimo (servidor standalone do Next)
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 --ingroup nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
