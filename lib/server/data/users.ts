import "server-only";

import {
  toAdminPermissions,
  type AdminPermissions,
} from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import type { UserListQueryInput } from "@/lib/schemas/user.schema";
import type { Prisma, Status, UserRole } from "@prisma/client";
import type { PaginationMeta } from "./uploads";

export type ManagedUser = {
  id: string;
  name: string | null;
  email: string;
  role: UserRole;
  accessStatus: Status;
  createdAt: string;
  permissions: AdminPermissions;
};

export type ManagedUsersResponse = {
  users: ManagedUser[];
  meta: PaginationMeta & { pendingItems: number };
  canManage: boolean;
};

export const managedUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  accessStatus: true,
  createdAt: true,
  canManageComplementar: true,
  canManageExtensao: true,
  canManageEstagio: true,
  canManageUsers: true,
  canViewAuditLog: true,
} satisfies Prisma.UserSelect;

export function toManagedUser(
  user: Prisma.UserGetPayload<{ select: typeof managedUserSelect }>,
): ManagedUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    accessStatus: user.accessStatus,
    createdAt: user.createdAt.toISOString(),
    permissions: toAdminPermissions(user),
  };
}

type ManagedUserRow = Prisma.UserGetPayload<{ select: typeof managedUserSelect }>;

function activePermissionCount(user: ManagedUserRow) {
  return Object.values(toAdminPermissions(user)).filter(Boolean).length;
}

/**
 * Pendentes sempre primeiro; depois o campo escolhido e, no empate, o e-mail.
 * Mesma regra que a tela usava, agora sobre a lista inteira e não só a página.
 */
function compareManagedUsers(
  a: ManagedUserRow,
  b: ManagedUserRow,
  sortBy: UserListQueryInput["sortBy"],
  sortDir: UserListQueryInput["sortDir"],
) {
  const aPending = a.accessStatus === "PENDING";
  const bPending = b.accessStatus === "PENDING";
  if (aPending !== bPending) return aPending ? -1 : 1;

  const direction = sortDir === "asc" ? 1 : -1;
  const byField = (() => {
    switch (sortBy) {
      case "createdAt":
        return a.createdAt.getTime() - b.createdAt.getTime();
      case "role":
        return a.role.localeCompare(b.role, "pt-BR");
      case "status":
        return a.accessStatus.localeCompare(b.accessStatus, "pt-BR");
      case "permissions":
        return activePermissionCount(a) - activePermissionCount(b);
      case "name":
        return (a.name ?? "").localeCompare(b.name ?? "", "pt-BR");
      case "email":
        return 0;
    }
  })();
  if (byField !== 0) return byField * direction;
  return a.email.localeCompare(b.email, "pt-BR") * direction;
}

export async function listManagedUsers(
  query: UserListQueryInput,
): Promise<ManagedUsersResponse> {
  const search = query.q.trim();
  const { page, pageSize } = query;
  const skip = (page - 1) * pageSize;

  const where: Prisma.UserWhereInput = {
    ...(query.role ? { role: query.role } : {}),
    ...(query.accessStatus ? { accessStatus: query.accessStatus } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  // Ordena no servidor sobre todos os resultados da busca (a contagem de
  // permissões não é ordenável pelo Prisma). São poucas colunas por usuário e
  // o total de usuários do curso é pequeno, então cabe em memória.
  const [matching, pendingItems] = await Promise.all([
    db.user.findMany({ where, select: managedUserSelect }),
    db.user.count({ where: { accessStatus: "PENDING" } }),
  ]);
  const totalItems = matching.length;
  const users = matching
    .sort((a, b) => compareManagedUsers(a, b, query.sortBy, query.sortDir))
    .slice(skip, skip + pageSize);

  return {
    users: users.map(toManagedUser),
    meta: {
      totalItems,
      totalPages: Math.ceil(totalItems / pageSize),
      currentPage: page,
      pageSize,
      pendingItems,
    },
    canManage: true,
  };
}
