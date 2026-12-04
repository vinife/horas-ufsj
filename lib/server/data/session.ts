import "server-only";

import {
  EMPTY_ADMIN_PERMISSIONS,
  hasAnyAdminPermission,
  toAdminPermissions,
} from "@/lib/auth/permissions";
import type { AuthUser } from "@/components/providers/auth-provider";
import { db } from "@/lib/db";
import { cache } from "react";
import { getCurrentSession } from "../auth";

/**
 * Usuário autenticado no formato consumido pelo cliente (`useAuth`).
 * Lê papel e permissões do banco, não da sessão, para refletir mudanças
 * feitas depois do login.
 */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const session = await getCurrentSession();
  if (!session) return null;

  const user = await db.user.findUnique({
    where: { id: session.sub },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      accessStatus: true,
      canManageComplementar: true,
      canManageExtensao: true,
      canManageEstagio: true,
      canManageUsers: true,
      canViewAuditLog: true,
      onboardingSeen: true,
    },
  });

  if (!user) return null;

  const isAdmin = user.role === "ADMIN";
  const permissions = isAdmin
    ? toAdminPermissions(user)
    : EMPTY_ADMIN_PERMISSIONS;
  const hasAnyPermission = hasAnyAdminPermission(permissions);

  // Admin sem nenhuma permissão vê a quem pedir acesso.
  const responsibleEmails =
    isAdmin && !hasAnyPermission
      ? (
          await db.user.findMany({
            where: {
              role: "ADMIN",
              accessStatus: "APPROVED",
              canManageUsers: true,
            },
            select: { email: true },
            orderBy: { email: "asc" },
          })
        ).map((manager) => manager.email)
      : [];

  return {
    id: user.id,
    name: user.name ?? session.name,
    email: user.email ?? session.email,
    provider: session.provider,
    role: isAdmin ? "admin" : "student",
    accessStatus: user.accessStatus,
    permissions,
    hasAnyAdminPermission: hasAnyPermission,
    responsibleEmails,
    onboardingSeen: user.onboardingSeen,
  };
});
