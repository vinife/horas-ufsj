import "server-only";
import { audit, auditStandalone } from "@/lib/audit/audit";
import type { AdminPermissions } from "@/lib/auth/permissions";
import { EMPTY_ADMIN_PERMISSIONS } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import type { DemoLoginKind } from "@/lib/schemas/auth.schema";
import { createSession } from "@/lib/session";

/**
 * Login de demonstração (avaliação do sistema sem conta UFSJ/Google).
 *
 * Liga só com `DEMO_LOGIN=true` no ambiente. Lido direto do `process.env`, e
 * não por `getSetting`, de propósito: não pode ser ligado pela tela de
 * Configurações num deploy real. Sem a variável, os botões somem do login, a
 * action responde 404 e a faixa "Modo demonstração" desaparece.
 */
export function isDemoLoginEnabled() {
  return process.env.DEMO_LOGIN === "true";
}

const ALL_ADMIN_PERMISSIONS: AdminPermissions = {
  canManageComplementar: true,
  canManageExtensao: true,
  canManageEstagio: true,
  canManageUsers: true,
  canViewAuditLog: true,
};

/** Contas fixas e compartilhadas. `.invalid` é reservado: nenhum e-mail chega a ninguém. */
export const DEMO_ACCOUNTS = {
  student: { name: "Aluno (demonstração)", email: "demo.aluno@demo.invalid", role: "STUDENT" },
  admin: { name: "Administrador (demonstração)", email: "demo.admin@demo.invalid", role: "ADMIN" },
} as const;

/**
 * Garante a conta de demonstração aprovada (e, no admin, com todas as
 * permissões). Roda a cada login, então a conta se "conserta sozinha" se
 * alguém a recusar ou tirar permissões durante a avaliação.
 */
export async function ensureDemoUser(kind: DemoLoginKind) {
  const account = DEMO_ACCOUNTS[kind];
  const data = {
    name: account.name,
    role: account.role,
    accessStatus: "APPROVED" as const,
    reviewedAt: new Date(),
    ...(kind === "admin" ? ALL_ADMIN_PERMISSIONS : EMPTY_ADMIN_PERMISSIONS),
  };

  return db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email: account.email }, select: { id: true } });
    if (existing) {
      return tx.user.update({ where: { id: existing.id }, data, select: { id: true } });
    }
    const created = await tx.user.create({ data: { ...data, email: account.email }, select: { id: true } });
    await audit(tx, {
      action: "user.create",
      entityType: "User",
      entityId: created.id,
      actor: { type: "user", id: created.id, label: account.name },
      metadata: { origin: "demo-login", role: account.role, accessStatus: "APPROVED" },
    });
    return created;
  });
}

/** Cria a sessão de demonstração e registra o login na auditoria. */
export async function startDemoSession(kind: DemoLoginKind) {
  const account = DEMO_ACCOUNTS[kind];
  const user = await ensureDemoUser(kind);
  const role = kind === "admin" ? "admin" : "student";

  const session = await createSession({
    sub: user.id,
    email: account.email,
    name: account.name,
    provider: "demo",
    role,
    permissions: kind === "admin" ? ALL_ADMIN_PERMISSIONS : EMPTY_ADMIN_PERMISSIONS,
  });

  await auditStandalone({
    action: "auth.login.success",
    entityType: "User",
    entityId: user.id,
    actor: { type: "user", id: user.id, label: account.name },
    metadata: { provider: "demo", role },
  });

  return { session, redirectTo: role === "admin" ? "/admin" : "/student" };
}
