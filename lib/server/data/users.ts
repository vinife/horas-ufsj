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

  const [users, totalItems, pendingItems] = await Promise.all([
    db.user.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: [{ accessStatus: "asc" }, { createdAt: "desc" }],
      select: managedUserSelect,
    }),
    db.user.count({ where }),
    db.user.count({ where: { accessStatus: "PENDING" } }),
  ]);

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
