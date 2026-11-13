# Avisos de marcos de horas por email — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Avisar por email os responsáveis de cada tipo de hora quando um aluno completa 270h de Complementares, 330h de Extensão ou atinge 180h de Estágio — uma única vez por aluno e tipo — e garantir que toda novidade nos pedidos do aluno gere email.

**Architecture:** Lógica pura de totais/marcos em `lib/hour-milestones/rules.ts` (testável com `bun test`), e um orquestrador `lib/email/hour-milestones.ts` que lê certificados aprovados, marca o envio no `User` com `updateMany` condicional e enfileira emails via `enqueueEmail`. As três rotas de admin que aprovam horas chamam o orquestrador.

**Tech Stack:** Next.js 16 App Router, Prisma 7 (PostgreSQL), BullMQ (`lib/email/queue.ts`), Gmail API, `bun test`.

**Spec:** `docs/superpowers/specs/2026-11-12-hour-milestone-emails-design.md`

## Global Constraints

- Complementares: **270h**; Extensão: **330h**; Estágio: teto **180h** (`COMPLEMENTAR_HOUR_TYPE_CAPS.ESTAGIO_NAO_OBRIGATORIO_TRAINEE`).
- Totais contam somente certificados `status = "APPROVED"` com `hours` não nulo.
- Estágio = certificados com `internshipId` não nulo. Complementares = `COMPLEMENTAR` com `internshipId` nulo + `min(estágio, 180)`. Extensão = `EXTENSAO` com `extensionProjectId` não nulo.
- Destinatários: `role = "ADMIN"`, `accessStatus = "APPROVED"`, com `canManageComplementar` / `canManageExtensao` / `canManageEstagio` conforme o tipo.
- Marco já marcado nunca é limpo nem reenviado. Sem disparo retroativo em massa.
- Falhas no cálculo/envio são logadas (`console.error("[HourMilestones] ...")`) e nunca alteram a resposta da rota.
- Textos de email em português, no estilo de `studentStatusUpdateEmail`.
- `getExtensionUsedHours` (inclui pendentes) não muda.

## Review Focus

- Aluno já acima do limite antes do deploy: o aviso sai na próxima aprovação dele, uma vez só → teste `detects milestone already exceeded` (Task 1).
- Estágio > 180h não pode inflar Complementares além de 180h de estágio → teste `caps internship contribution to complementar at 180` (Task 1).
- Certificados `PENDING`/`REJECTED` ou `hours: null` não contam → teste `ignores non-approved and null-hours certificates` (Task 1).
- Duas aprovações concorrentes não podem gerar dois avisos → `updateMany` condicional com `count === 1` (Task 2, verificação manual no Step 5).
- Nenhum admin com a permissão: não falha, só não envia → verificação manual no Step 5 (Task 2).
- **Working tree sujo:** a branch tem alterações não commitadas do usuário em vários destes arquivos (ex.: `app/api/admin/internships/[id]/hours/route.ts`, `prisma/schema.prisma`, `package.json`). Nos commits, usar `git add` apenas dos arquivos listados na task e **perguntar ao usuário antes de commitar** arquivos que já tinham mudanças dele.

---

### Task 1: Regras puras de totais e marcos

**Files:**
- Create: `lib/hour-milestones/rules.ts`
- Test: `lib/hour-milestones/rules.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type MilestoneKind = "COMPLEMENTAR" | "EXTENSAO" | "ESTAGIO";
  export type MilestoneCertificate = {
    certificatetype: "COMPLEMENTAR" | "EXTENSAO";
    status: "PENDING" | "APPROVED" | "REJECTED";
    hours: number | null;
    internshipId: string | null;
    extensionProjectId: string | null;
  };
  export type HourTotals = { complementar: number; extensao: number; estagio: number };
  export type MilestoneLimits = { complementar: number; extensao: number; estagio: number };
  export const DEFAULT_MILESTONE_LIMITS: MilestoneLimits; // { complementar: 270, extensao: 330, estagio: 180 }
  export function computeHourTotals(certs: MilestoneCertificate[], estagioCap: number): HourTotals;
  export function reachedMilestones(totals: HourTotals, limits: MilestoneLimits): MilestoneKind[];
  ```
  Módulo puro: não importa `@/lib/db`. `estagio` em `DEFAULT_MILESTONE_LIMITS` vem de `COMPLEMENTAR_HOUR_TYPE_CAPS.ESTAGIO_NAO_OBRIGATORIO_TRAINEE`. `reachedMilestones` usa `>=`.

- [ ] **Step 1: Write the failing tests** (`bun:test`)

  - `sums only approved certificates per kind`: 2 complementares aprovados (100, 50) + 1 extensão aprovada (200) + estágio aprovado 90 → `{ complementar: 240, extensao: 200, estagio: 90 }`.
  - `ignores non-approved and null-hours certificates`: complementar PENDING 100, REJECTED 100, APPROVED `hours: null` → todos os totais `0`.
  - `caps internship contribution to complementar at 180`: complementar aprovado 100 + estágio aprovado 250 → `{ complementar: 280, estagio: 250 }`.
  - `ignores EXTENSAO certificates without extensionProjectId`: EXTENSAO aprovado 300 sem projeto → `extensao: 0`.
  - `detects milestone already exceeded`: `reachedMilestones({ complementar: 300, extensao: 330, estagio: 179 }, DEFAULT_MILESTONE_LIMITS)` → `["COMPLEMENTAR", "EXTENSAO"]`.
  - `reaches estagio at exactly 180`: `{ complementar: 0, extensao: 0, estagio: 180 }` → `["ESTAGIO"]`.

- [ ] **Step 2: Run to verify failure**

  Run: `bun test lib/hour-milestones/rules.test.ts`
  Expected: FAIL (módulo não existe).

- [ ] **Step 3: Implement `computeHourTotals` e `reachedMilestones` em `lib/hour-milestones/rules.ts`**

- [ ] **Step 4: Run to verify pass**

  Run: `bun test lib/hour-milestones/rules.test.ts`
  Expected: 6 pass, 0 fail.

- [ ] **Step 5: Commit**

  ```bash
  git add lib/hour-milestones/
  git commit -m "feat: add pure hour milestone rules"
  ```

---

### Task 2: Migration, template e orquestrador de avisos

**Files:**
- Modify: `prisma/schema.prisma` (model `User`, model `SystemConfig`)
- Create: `prisma/migrations/<timestamp>_hour_milestone_notifications/migration.sql`
- Modify: `lib/email/templates.ts`
- Create: `lib/email/hour-milestones.ts`

**Interfaces:**
- Consumes: `computeHourTotals`, `reachedMilestones`, `DEFAULT_MILESTONE_LIMITS`, `MilestoneKind` (Task 1); `enqueueEmail` (`lib/email/queue.ts`); `db` (`lib/db.ts`).
- Produces:
  ```ts
  // lib/email/templates.ts
  export function hourMilestoneEmail(args: {
    adminName: string;
    studentName: string;
    studentEmail: string;
    kind: MilestoneKind;
    totalHours: number;
    limitHours: number;
  }): { subject: string; html: string };

  // lib/email/hour-milestones.ts
  export async function notifyHourMilestones(userId: string): Promise<void>; // nunca lança
  ```

- [ ] **Step 1: Schema + migration**

  - `User`: `complementarCompletedNotifiedAt DateTime?`, `extensaoCompletedNotifiedAt DateTime?`, `estagioCapNotifiedAt DateTime?` (comentário `// --- AVISOS DE MARCOS DE HORAS (enviados aos responsáveis) ---`).
  - `SystemConfig`: `extensaoLimit @default(330)`, `complementarLimit @default(270)` (atualizar os comentários).
  - Gerar com `bunx prisma migrate dev --name hour_milestone_notifications --create-only`, revisar o SQL e acrescentar ao final:
    ```sql
    UPDATE "SystemConfig" SET "extensaoLimit" = 330, "complementarLimit" = 270 WHERE "id" = 'current_config';
    ```
  - Atualizar os fallbacks `?? 200` → `?? 330` em `app/api/student/extensions/_shared.ts` e `?? 120` → `?? 270` em `app/api/student/uploads/_shared.ts` (com os comentários).

- [ ] **Step 2: Apply and verify**

  Run: `bunx prisma migrate dev && bunx prisma generate`
  Expected: migration aplicada; `bunx tsc --noEmit` sem erros novos.

- [ ] **Step 3: Template `hourMilestoneEmail`**

  Títulos por tipo: `COMPLEMENTAR` → "Aluno completou as horas complementares"; `EXTENSAO` → "Aluno completou as horas de extensão"; `ESTAGIO` → "Aluno atingiu o máximo de horas de estágio". Assunto: `[Horas UFSJ] <título> — <studentName>`. Corpo: saudação ao admin, nome + email do aluno, `<totalHours>h de <limitHours>h`, "Acesse o sistema para mais detalhes." Usa `wrapEmailBody`.

- [ ] **Step 4: Implement `notifyHourMilestones(userId)`**

  1. Busca o usuário (`name`, `email`, três campos `*NotifiedAt`) e `SystemConfig` (`complementarLimit`, `extensaoLimit`); limites = config ou `DEFAULT_MILESTONE_LIMITS`; `estagio` sempre do default.
  2. Busca certificados do aluno com `status: "APPROVED"` (select dos campos de `MilestoneCertificate`), calcula totais e marcos.
  3. Para cada marco cujo campo ainda é `null`: `db.user.updateMany({ where: { id: userId, <campo>: null }, data: { <campo>: new Date() } })`; segue só se `count === 1`.
  4. Busca admins aprovados com a permissão do tipo e chama `enqueueEmail` para cada um com `hourMilestoneEmail`.
  5. Tudo dentro de `try/catch` com `console.error("[HourMilestones] Falha ao processar marcos:", error)`.

  Mapa tipo → (campo `User`, permissão): `COMPLEMENTAR` → (`complementarCompletedNotifiedAt`, `canManageComplementar`); `EXTENSAO` → (`extensaoCompletedNotifiedAt`, `canManageExtensao`); `ESTAGIO` → (`estagioCapNotifiedAt`, `canManageEstagio`).

- [ ] **Step 5: Verify**

  Run: `bunx tsc --noEmit && bun run lint`
  Expected: sem erros novos. Revisar no código que o envio só ocorre após `count === 1` e que sem admins nada é lançado.

- [ ] **Step 6: Commit**

  ```bash
  git add prisma/schema.prisma prisma/migrations/*_hour_milestone_notifications lib/email/ app/api/student/extensions/_shared.ts app/api/student/uploads/_shared.ts
  git commit -m "feat: notify hour-type admins when students reach hour milestones"
  ```

---

### Task 3: Ligar o aviso às rotas de aprovação e auditar emails do aluno

**Files:**
- Modify: `app/api/admin/uploads/_shared.ts` (após `enqueueEmail` do aluno, ~linha 509)
- Modify: `app/api/admin/extensions/[id]/certificate/route.ts` (após `enqueueEmail`, ~linha 98)
- Modify: `app/api/admin/internships/[id]/hours/route.ts` (após `enqueueEmail`, ~linha 151)
- Audit: `app/api/admin/internships/[id]/route.ts`, `.../documents/[documentId]/route.ts`, `.../finalize/route.ts`, `app/api/admin/extensions/[id]/route.ts`

**Interfaces:**
- Consumes: `notifyHourMilestones(userId: string): Promise<void>` (Task 2).

- [ ] **Step 1: Chamar `await notifyHourMilestones(<userId>)`**

  - uploads: só quando `body.decision === "allow"`, com `current.userId`.
  - extensions certificate: só quando `body.decision === "allow"`, com `project.userId`.
  - internship hours: sempre (horas foram definidas), com `internship.userId`.
  Fora do `if (…user.email)` do email do aluno.

- [ ] **Step 2: Auditoria de emails do aluno**

  Em cada rota de admin listada em Files, conferir que todo ramo que altera `status`, `hours` ou `feedback` de um pedido do aluno chega a um `enqueueEmail` com `studentStatusUpdateEmail`. Para cada ramo sem email, adicionar um no mesmo padrão. Registrar no commit quais ramos foram cobertos (ou "nenhum faltando").

- [ ] **Step 3: Verify**

  Run: `bunx tsc --noEmit && bun run lint && bun test`
  Expected: sem erros; testes da Task 1 passando.

- [ ] **Step 4: Teste manual**

  Com `bun dev` e worker ativo: aprovar certificados de um aluno de teste até ≥270h complementares → log/email para admins com `canManageComplementar`; aprovar outro certificado → nenhum novo aviso; conferir `complementarCompletedNotifiedAt` preenchido no banco.

- [ ] **Step 5: Commit**

  ```bash
  git add app/api/admin/uploads/_shared.ts "app/api/admin/extensions/[id]/certificate/route.ts" "app/api/admin/internships/[id]/hours/route.ts"  # + rotas alteradas na auditoria
  git commit -m "feat: trigger hour milestone notifications on approvals"
  ```
