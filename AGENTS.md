# Project Guidelines for `horas-ufsj`

This document outlines the conventions, technologies, and structural guidelines for the `horas-ufsj` project. Adhering to these guidelines ensures consistency, maintainability, and efficient collaboration.

## 1. Project Overview

`horas-ufsj` is a web application built with Next.js, designed to manage and track student/admin hours, likely related to academic or extracurricular activities at UFSJ. It features an authentication system, admin and student dashboards, and API endpoints for data management.

## 2. Technologies Used

- **Framework:** Next.js (React)
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **Database/ORM:** Prisma
- **Authentication:** own cookie session in Redis (`lib/session.ts`) with Google OAuth and the UFSJ CAS (`app/api/auth/*`); no NextAuth. `AUTH_URL` is the public base URL used in the OAuth/CAS callback URLs.
- **Runtime and package manager:** **Bun** everywhere (`bun add`, `bun run`, `bunx --bun`, TS run directly, `oven/bun` images; Bun loads `.env` by itself). Do not use npm, npx, tsx, node or dotenv. Server-side TS outside Next runs with `bun --conditions=react-server` (shared code imports `server-only`).
- **Linting/Formatting:** ESLint

## 3. Code Structure

The project follows a standard Next.js app router structure with additional custom directories:

- `app/`: Contains all Next.js routes, API endpoints, and global layouts/styles.
  - `app/(auth)/`: Authentication-related pages (e.g., login).
  - `app/(dashboard)/`: Dashboard pages, segmented by user roles (admin, student).
  - `app/actions/`: Server Actions (`"use server"`), split into `student/` and `admin/` — the default way the client talks to the backend.
  - `app/api/`: Route Handlers kept only for OAuth (`auth/signin`, `auth/callback`), binary file streaming (`files/*`, `admin/audit/export` CSV), uploads that report progress via XHR, and `health` (healthcheck: DB + Redis, 5 s cache, no versions/errors; external access only with `X-Health-Token` = `HEALTH_TOKEN`).
- `components/`: React components, in layers — each layer may only import from the layers to its left: `ui` ← `ds` ← `layout` / `shared` ← `features` ← `app`.
  - `components/ui/`: shadcn primitives (generated; style changes go through tokens).
  - `components/ds/`: Design System — generic, no business rules: `button`/`card` wrappers, `badges/`, `data/` (pagination, skeletons, meters), `feedback/` (toasts, deadline indicator), `theme-toggle`.
  - `components/layout/`: App chrome (`header/`).
  - `components/shared/`: Cross-feature widgets (`file-viewer/`, `upload-input`, `onboarding/`). Each tab's "Como funciona" content lives in `components/features/<domain>/*-onboarding.tsx` (keys in `lib/schemas/onboarding.schema.ts`, seen state in `User.onboardingSeen`); derive deadlines/limits from `lib/internship/rules.ts` and `lib/hour-milestones/rules.ts` instead of hardcoding them.
  - `components/features/<domain>/`: Domain screens, cards and dialogs (`complementar/`, `extensao/`, `estagio/`, `usuarios/`). Shared domain types used by lower layers live in `lib/types/`.
  - `components/providers/`: Context providers for global state or services.
  - Use `@/components/ds/button` and `@/components/ds/card` instead of the `ui/` versions outside `ds/`/`ui/` (enforced by ESLint). No barrel `index.ts` files.
- `app/styles/tokens.css`: Theme tokens (light `:root`, dark `.dark`) and the design-system rules (surfaces, radii, heights, status colors). `app/globals.css` maps them to Tailwind via `@theme inline`.
- `lib/`: Utility functions, hooks, schemas, and authentication logic.
  - `lib/settings/`: System settings editable at `/admin/configuracoes` (permission `canManageUsers`): registry of sections (`registry.ts` + `definitions/*`, each with zod schema, defaults, optional `.env` fallback and secret fields), `getSetting(key)`/`saveSetting` in `server.ts` (Redis cache → DB `SystemSetting` → `.env` → defaults; versioned, audited as `settings.<key>.update` in `AuditLog`, publishes `settings:changed`), AES-256-GCM secrets (`crypto.ts`, `SETTINGS_ENCRYPTION_KEY`). **Read configurable values (hour limits, mail config, templates) through `getSetting`, never from constants or `process.env` directly**; constants like `COMPLEMENTAR_HOUR_TYPE_CAPS` are only defaults. Client screens get hour limits via `useHourLimits()`.
  - `lib/server/`: Server-only layer (`import "server-only"`): auth guards (`auth.ts`), `DomainError` (`errors.ts`), `runAction`/`runRoute` (`action.ts`), reads (`data/`) and mutations/side effects (`services/`).
  - `lib/audit/`: audit trail (see 4.6): `audit(tx, event)` / `auditOperation` / `auditStandalone` (`audit.ts`), request context in `AsyncLocalStorage` (`context.ts`: requestId, IP, user agent, actor), `diffChanges` (`diff.ts`), central secret redaction (`redact.ts`), chain verification (`verify.ts`), CSV (`csv.ts`) and pt-BR labels (`labels.ts`).
  - `lib/logger.ts`: operational log (pino, one JSON line per event on stdout, `service`/`scope`/`requestId`, secrets redacted). Use `createLogger("Scope")`; never `console.*` in server code (CLI output of scripts excepted).
  - `lib/backup/` + `lib/monitoring/heartbeat.ts`: backup routine, retention, streaming encryption, restore, `horas_app` provisioning (`app-role.ts`); heartbeats (`<service>:heartbeat` in Redis + `/tmp/alive` for the Docker healthcheck).
  - `lib/auth/`: Authentication strategies, access control, and permissions.
  - `lib/schemas/`: Zod schemas for data validation.
  - `lib/validators/`: Custom validation logic.
- `prisma/`: Prisma schema, migrations, and seed data.
- `public/`: Static assets (images, fonts, etc.).
- `workers/mail-worker.ts`: Node process (same code/Dockerfile, target `mail-worker`) that owns **all e-mail traffic**: consumes `send-mail` (SMTP via Nodemailer), `scheduled-emails` (admin digest / internship reminders) and `mail-inbox` (IMAP polling that imports complementary-hour certificates and enqueues them for the AI). Code lives in `lib/email/` (`config.ts` turns the `mail.smtp`/`mail.inboxes` settings into SMTP/IMAP config — missing credentials disable only that part, never crash; `inbox/` for IMAP; `connection-test.ts` runs the settings page "Testar conexão" from the `settings-test-mail` queue). It re-applies settings without restarting (Redis `settings:changed` + periodic version check). Email texts come from editable templates (`lib/email/template-definitions.ts`, loaded with `getTemplateContent(id)`). The Next app never sends e-mail directly — it only calls `enqueueMail()` from `lib/email/queue.ts`. Imported e-mails are tracked in `InboundEmail` (idempotency) and certificates get `source = EMAIL`.
- `worker-ia/`: Python worker (BullMQ + Gemini) that pre-analyzes certificates from the `certificados` queue and writes the `ai*` columns of `Certificate`. Self-contained (own `pyproject.toml`/`uv.lock`/`Dockerfile`); see `worker-ia/CLAUDE.md`.
- `workers/backup-worker.ts` (target `backup`, with `postgresql16-client`): daily `pg_dump` (`BACKUP_CRON`), AES-256-GCM encryption (`BACKUP_ENCRYPTION_KEY`), GFS retention locally and in a Shared Drive, status in Redis `backup:status`; also runs the daily audit purge (`audit_purge()`, retention from setting `audit.retentionDays`). `workers/restore-backup.ts` runs via the `restore` service (`--profile tools`, owner credentials).
- `deploy/Caddyfile`: reverse proxy with automatic HTTPS (`APP_DOMAIN`, `ACME_EMAIL`), security headers, `X-Request-Id`, blocks external `/api/health` without `X-Health-Token`.
- `docker-compose.yml` (production: caddy, postgres, redis, migrate, web, worker, mail-worker, backup; `restore` under the `tools` profile; `mailpit` under `dev`) and `docker-compose.dev.yml` (dev override: only Postgres/Redis on 127.0.0.1). **Only `caddy` publishes ports (80/443)**; every service has a healthcheck; nobody mounts `docker.sock`; json-file logs rotate at 10 MB × 5.
- `db-tests/`: tests against a real Postgres (`TEST_DATABASE_URL=… bun run test:db`), skipped by `bun test`.

## 4. Development Conventions

### 4.1. TypeScript Usage

- Always use TypeScript for new files and components.
- Strive for strong typing. Avoid `any` where possible.
- Define clear interfaces or types for props, state, and API responses.

### 4.2. React Components

- **Functional Components:** Prefer functional components over class components.
- **Naming:** Files in kebab-case (e.g., `status-badge.tsx`); the exported component in PascalCase (`StatusBadge`).
- **Props:** Use destructuring for props and define their types clearly.
- **Styling:** Utilize Tailwind CSS classes for styling. Avoid inline styles unless absolutely necessary.
- **Modularity:** Keep components small, focused, and reusable.
- **Textos da interface (pt-BR):**
  - Capitalização de frase em tudo (títulos, abas, botões, rótulos): maiúscula só na primeira palavra e em nomes próprios/siglas (UFSJ, CCOMP, PET/GET, Google Drive, Empresa Júnior, Atlética, Horas UFSJ). Nomes de documentos em minúscula no meio da frase ("envie o termo de rescisão").
  - Glossário: **recusar / recusado / motivo da recusa** (nunca negar, rejeitar); **certificado** para o documento de horas complementares; **projeto de extensão** (não proposta); **e-mail**; **limite** (não teto); **enviar / envio** (não upload, submissão).
  - Toasts: o título diz o que aconteceu; a descrição só existe se orientar o que fazer. Sem "com sucesso". Erro: "Não foi possível carregar X" / "Tente novamente em instantes."
  - Placeholders sem reticências; estados de carregamento com "…" ("Salvando…"). Formatos em sigla (PDF, JPG, PNG). Sem jargão técnico (cards, URL, fluxo, SSO). Plural correto com números.
  - Enums e status internos (`REJECTED`, `REJEITADO`) não mudam — só o texto exibido.

### 4.3. Styling with Tailwind CSS

- Use Tailwind CSS utility classes directly in JSX.
- For complex or repetitive styles, consider using `@apply` in `globals.css` or creating custom utility classes (sparingly).
- Ensure responsiveness using Tailwind's breakpoint prefixes.

### 4.4. Backend: Server Actions, data layer and Route Handlers

- **Mutations and client reads use Server Actions** in `app/actions/`. Keep them thin: `runAction(async () => { guard → parseOrThrow → service/data })`.
- **Every exported action is a public endpoint**: call `requireStudent()` / `requireAdmin(permission)` from `lib/server/auth.ts` first, and scope student queries to `session.sub`.
- Validate all client input (ids included) with Zod schemas from `lib/schemas` via `lib/validators/parse.ts`.
- Actions return `ActionResult<T>` (`lib/action-result.ts`); expected failures are thrown as `DomainError` and converted by `runAction`. On the client, call `unwrap(await someAction(...))` inside React Query `queryFn`/`mutationFn`.
- Server Components load data directly from `lib/server/data/*` (e.g. the dashboard pages load the current user via `getCurrentUser()`).
- **Route Handlers (`app/api/`) only** for OAuth redirects, binary file streaming (including the audit CSV export), uploads with progress bars and `/api/health`. They use the same guards and services, wrapped in `runRoute("METHOD /path", …)`.
- Name every action in its wrapper: `runAction("nomeDaAction", async () => …)`. The wrapper opens the request context (requestId/IP/actor) and records 401/403 as `access.denied` audit events.
- `proxy.ts` only performs optimistic redirects, session refresh and the `x-request-id` header; authorization always happens in the guards.

### 4.5. Prisma Usage

- **Schema:** Define database schema in `prisma/schema.prisma`.
- **Migrations:** Use `prisma migrate dev` for generating and applying migrations. Always review generated migration files.
- **Client:** Use the Prisma Client for all database interactions.
- **Seed Data:** Maintain `prisma/seed.ts` for development data.
- **Contract with `worker-ia/`:** the worker reads/writes `Certificate` via raw SQL, mirrors the `ComplementarHourType` enum and its DEFAULT rules (`COMPLEMENTAR_HOUR_TYPE_CAPS`/`COMPLEMENTAR_HOUR_TYPE_COUNTING` ↔ `worker-ia/src/rules.py`) and reads the admin-edited values from `SystemSetting` key `hours` (`types.<TYPE>.{totalCap,hoursPerUnit,unit,perCertificateCap}`). Any change to these tables/enums/caps or to the queue name must update the worker **in the same commit**; `cd worker-ia && uv run pytest` checks enum/caps parity.
- **Deploy:** migrations are applied by the `migrate` service (`bunx --bun prisma migrate deploy` + `scripts/db-provision.ts`) before `web` and the workers start.
- **Database roles:** web and workers connect as `horas_app` (no DDL, not owner; on `AuditLog` only `SELECT`/`INSERT`, plus `EXECUTE audit_purge`). Only `migrate`/`restore` use the owner (`POSTGRES_USER`). New tables get the grants automatically on the next deploy (`db-provision.ts` re-runs).
- **`AuditLog` contract:** append-only, enforced by triggers (UPDATE/DELETE/TRUNCATE raise; only `audit_purge()` deletes). `seq`, `prevHash`, `hash` and `occurredAt` are set by the `BEFORE INSERT` trigger (`audit_row_hash()` = the only hash implementation, also used by `audit:verify`). Never add FKs to it, never update it; changing `audit_row_canonical` requires a migration that keeps old rows verifiable. `worker-ia/src/audit.py` inserts with raw SQL in the same transaction as the `ai*` update.

### 4.6. Audit trail (mandatory)

- **Every business mutation calls `audit(tx, event)` inside the SAME Prisma transaction as the change** (`db.$transaction(async (tx) => { … await audit(tx, {…}) })`; in array transactions add `auditOperation(db, event)` to the list). If the change fails there is no log; if the log fails the change rolls back. A generic Prisma extension is NOT a substitute.
- Events without a data change (login/logout, denied access, export, verification) use `auditStandalone(event)` (never throws).
- Action names: `domain.entity.verb`, lowercase English (`certificate.review`, `user.permission.update`, `settings.mail.smtp.update`, `auth.login.failure`, `internship.document.review`, `backup.run`). Add the pt-BR label to `lib/audit/labels.ts`.
- `changes`: only changed fields, `{ field: { before, after } }`, built with `diffChanges(before, after, { fields })`. Secrets (`isSecretField`, settings `secretFields`) become `"[REDACTED]"`. Keep `metadata` small: ids, decision, reason — never file contents, e-mail bodies or AI raw text (LGPD minimization).
- The actor comes from the request context (`requireSession` sets it) or the process actor (`setProcessActor` in workers); pass `actor` explicitly only when neither applies (e.g. login callback).
- Reading the trail requires `requireAdmin("canViewAuditLog")`; there is no edit/delete path in the app.

### 4.7. Linting and Formatting

- The project uses ESLint for code linting (`eslint.config.mjs`).
- Ensure your editor integrates with ESLint to catch issues during development.
- Run `bun lint`, `bunx tsc --noEmit` and `bun test` before committing (and `bun run test:db` when touching migrations or the audit trail).

## 5. Running the Project

1.  **Install dependencies:**
    ```bash
    bun install
    ```
2.  **Set up environment variables:** Create a `.env` file based on `.env.example`. It is shared by the Next app, `worker-ia/` and docker compose.
    Start Postgres/Redis locally with:
    ```bash
    docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
    ```
3.  **Database setup:**
    ```bash
    bunx --bun prisma migrate dev
    bunx --bun prisma db seed
    ```
4.  **Start the development server:**
    ```bash
    bun dev
    ```
5.  **(Optional) AI worker:** `cd worker-ia && uv sync && uv run python -m src.main`
6.  **Production:** `docker compose up -d --build` (see `README.md`).

## 6. Git Workflow

- Follow a feature-branch workflow.
- Create descriptive commit messages.
- Before pushing, ensure all tests pass and linting checks are clear.
