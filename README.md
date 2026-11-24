This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Docker (produção)

O monorepo tem dois serviços próprios: o app Next.js (`Dockerfile`) e o worker de IA
(`worker-ia/Dockerfile`). O `docker-compose.yml` sobe tudo:

| Serviço | Função |
|---|---|
| `postgres` | banco (só rede interna) |
| `redis` | filas BullMQ `certificados` e `emails` (só rede interna) |
| `migrate` | roda `prisma migrate deploy` e termina |
| `web` | app Next.js na porta 3000 (sobe após o `migrate`) |
| `worker` | worker de IA (sobe após o `migrate`) |

```bash
cp .env.example .env        # preencha (inclui POSTGRES_PASSWORD e GEMINI_API_KEY)
docker compose up -d --build
docker compose ps
docker compose logs -f worker
```

Atualizar após um `git pull`: `docker compose up -d --build` (o `migrate` roda de novo
e só aplica migrations pendentes).

### Desenvolvimento local

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
bun dev                                       # app
cd worker-ia && uv run python -m src.main     # worker de IA (opcional)
```
