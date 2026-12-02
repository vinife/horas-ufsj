import "server-only";

import {
  toAdminPermissions,
  type AdminPermissions,
} from "@/lib/auth/permissions";
import { setContextActor } from "@/lib/audit/context";
import { db } from "@/lib/db";
import { deleteSession, getSession, type SessionPayload } from "@/lib/session";
import { cookies } from "next/headers";
import { cache } from "react";
import { forbidden, unauthorized } from "./errors";

export const SESSION_COOKIE = "session";

export type AdminPermission = keyof AdminPermissions;

export type AdminContext = {
  session: SessionPayload;
  admin: { id: string; permissions: AdminPermissions };
};

/**
 * Sessão do request atual (cookie → Redis). Memoizada por request com
 * `React.cache`, então pode ser chamada livremente por layouts, páginas,
 * Server Actions e Route Handlers sem custo extra.
 */
export const getCurrentSession = cache(
  async (): Promise<SessionPayload | null> => {
    const sessionId = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!sessionId) return null;
    return getSession(sessionId);
  },
);

export async function requireSession(): Promise<SessionPayload> {
  const session = await getCurrentSession();
  if (!session) throw unauthorized();
  const user = await db.user.findUnique({
    where: { id: session.sub },
    select: { id: true },
  });
  if (!user) {
    const sessionId = (await cookies()).get(SESSION_COOKIE)?.value;
    if (sessionId) await deleteSession(sessionId);
    throw unauthorized();
  }
  // Quem está agindo, para a auditoria e os logs desta requisição.
  setContextActor({ type: "user", id: session.sub, label: session.name ?? session.email ?? session.sub });
  return session;
}

export async function requireStudent(): Promise<SessionPayload> {
  const session = await requireSession();
  const user = await db.user.findUnique({ where: { id: session.sub }, select: { role: true } });
  if (user?.role !== "STUDENT") throw forbidden();
  return session;
}

const getApprovedAdmin = cache(async (userId: string) => {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      accessStatus: true,
      canManageComplementar: true,
      canManageExtensao: true,
      canManageEstagio: true,
      canManageUsers: true,
      canViewAuditLog: true,
    },
  });

  if (!user || user.role !== "ADMIN") return null;
  return user;
});

/**
 * Garante um administrador aprovado no banco (o papel na sessão não basta:
 * acesso e permissões podem ter mudado depois do login). Quando
 * `permission` é informado, também exige essa permissão.
 */
export async function requireAdmin(
  permission?: AdminPermission,
): Promise<AdminContext> {
  const session = await requireSession();
  const user = await getApprovedAdmin(session.sub);
  if (!user) throw forbidden();
  if (user.accessStatus !== "APPROVED") throw forbidden("Conta sem aprovação.");

  const permissions = toAdminPermissions(user);
  if (permission && !permissions[permission]) throw forbidden();

  return { session, admin: { id: user.id, permissions } };
}

/**
 * Verifica se o usuário da sessão pode acessar um recurso de um aluno:
 * o próprio aluno, ou um admin aprovado com a permissão indicada.
 */
export async function requireOwnerOrAdmin(
  ownerId: string,
  permission: AdminPermission,
): Promise<SessionPayload> {
  const session = await requireSession();
  const user = await db.user.findUnique({ where: { id: session.sub }, select: { role: true } });
  if (user?.role === "STUDENT") {
    if (session.sub !== ownerId) throw forbidden();
    return session;
  }
  await requireAdmin(permission);
  return session;
}
