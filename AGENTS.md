# Project Guidelines for `horas-ufsj`

This document outlines the conventions, technologies, and structural guidelines for the `horas-ufsj` project. Adhering to these guidelines ensures consistency, maintainability, and efficient collaboration.

## 1. Project Overview

`horas-ufsj` is a web application built with Next.js, designed to manage and track student/admin hours, likely related to academic or extracurricular activities at UFSJ. It features an authentication system, admin and student dashboards, and API endpoints for data management.

## 2. Technologies Used

- **Framework:** Next.js (React)
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **Database/ORM:** Prisma
- **Authentication:** NextAuth.js (implied by `app/api/auth` structure)
- **Package Manager:** Bun (primary), also `npm` for compatibility.
- **Linting/Formatting:** ESLint

## 3. Code Structure

The project follows a standard Next.js app router structure with additional custom directories:

- `app/`: Contains all Next.js routes, API endpoints, and global layouts/styles.
  - `app/(auth)/`: Authentication-related pages (e.g., login).
  - `app/(dashboard)/`: Dashboard pages, segmented by user roles (admin, student).
  - `app/actions/`: Server Actions (`"use server"`), split into `student/` and `admin/` — the default way the client talks to the backend.
  - `app/api/`: Route Handlers kept only for OAuth (`auth/signin`, `auth/callback`), binary file streaming (`files/*`) and uploads that report progress via XHR.
- `components/`: React components, in layers — each layer may only import from the layers to its left: `ui` ← `ds` ← `layout` / `shared` ← `features` ← `app`.
  - `components/ui/`: shadcn primitives (generated; style changes go through tokens).
  - `components/ds/`: Design System — generic, no business rules: `button`/`card` wrappers, `badges/`, `data/` (pagination, skeletons, meters), `feedback/` (toasts, deadline indicator), `theme-toggle`.
  - `components/layout/`: App chrome (`header/`).
  - `components/shared/`: Cross-feature widgets (`file-viewer/`, `upload-input`).
  - `components/features/<domain>/`: Domain screens, cards and dialogs (`complementar/`, `extensao/`, `estagio/`, `usuarios/`). Shared domain types used by lower layers live in `lib/types/`.
  - `components/providers/`: Context providers for global state or services.
  - Use `@/components/ds/button` and `@/components/ds/card` instead of the `ui/` versions outside `ds/`/`ui/` (enforced by ESLint). No barrel `index.ts` files.
- `app/styles/tokens.css`: Theme tokens (light `:root`, dark `.dark`) and the design-system rules (surfaces, radii, heights, status colors). `app/globals.css` maps them to Tailwind via `@theme inline`.
- `lib/`: Utility functions, hooks, schemas, and authentication logic.
  - `lib/server/`: Server-only layer (`import "server-only"`): auth guards (`auth.ts`), `DomainError` (`errors.ts`), `runAction`/`runRoute` (`action.ts`), reads (`data/`) and mutations/side effects (`services/`).
  - `lib/auth/`: Authentication strategies, access control, and permissions.
  - `lib/schemas/`: Zod schemas for data validation.
  - `lib/validators/`: Custom validation logic.
- `prisma/`: Prisma schema, migrations, and seed data.
- `public/`: Static assets (images, fonts, etc.).
- `worker-ia/`: Python worker (BullMQ + Gemini) that pre-analyzes certificates from the `certificados` queue and writes the `ai*` columns of `Certificate`. Self-contained (own `pyproject.toml`/`uv.lock`/`Dockerfile`); see `worker-ia/CLAUDE.md`.
- `docker-compose.yml` (production: postgres, redis, migrate, web, worker) and `docker-compose.dev.yml` (dev override: only Postgres/Redis on 127.0.0.1).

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
- **Route Handlers (`app/api/`) only** for OAuth redirects, binary file streaming and uploads with progress bars. They use the same guards and services, wrapped in `runRoute`.
- `proxy.ts` only performs optimistic redirects and session refresh; authorization always happens in the guards.

### 4.5. Prisma Usage

- **Schema:** Define database schema in `prisma/schema.prisma`.
- **Migrations:** Use `prisma migrate dev` for generating and applying migrations. Always review generated migration files.
- **Client:** Use the Prisma Client for all database interactions.
- **Seed Data:** Maintain `prisma/seed.ts` for development data.
- **Contract with `worker-ia/`:** the worker reads/writes `Certificate` via raw SQL and mirrors the `ComplementarHourType` enum and its caps (`lib/constants/complementar-hour-types.ts` ↔ `worker-ia/src/rules.py`). Any change to these tables/enums/caps or to the queue name must update the worker **in the same commit**; `cd worker-ia && uv run pytest` checks enum/caps parity.
- **Deploy:** migrations are applied by the `migrate` service (`prisma migrate deploy`) before `web` and `worker` start.

### 4.6. Linting and Formatting

- The project uses ESLint for code linting (`eslint.config.mjs`).
- Ensure your editor integrates with ESLint to catch issues during development.
- Run `bun lint` or `npm run lint` before committing to ensure adherence to code style.

## 5. Running the Project

1.  **Install dependencies:**
    ```bash
    bun install
    # or npm install
    ```
2.  **Set up environment variables:** Create a `.env` file based on `.env.example`. It is shared by the Next app, `worker-ia/` and docker compose.
    Start Postgres/Redis locally with:
    ```bash
    docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
    ```
3.  **Database setup:**
    ```bash
    bun prisma migrate dev
    bun prisma db seed
    ```
4.  **Start the development server:**
    ```bash
    bun dev
    # or npm run dev
    ```
5.  **(Optional) AI worker:** `cd worker-ia && uv sync && uv run python -m src.main`
6.  **Production:** `docker compose up -d --build` (see `README.md`).

## 6. Git Workflow

- Follow a feature-branch workflow.
- Create descriptive commit messages.
- Before pushing, ensure all tests pass and linting checks are clear.
