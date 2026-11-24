import "server-only";

import { EMPTY_ADMIN_PERMISSIONS } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import type { UpdateUserStatusInput } from "@/lib/schemas/user.schema";
import { managedUserSelect, toManagedUser } from "../data/users";
import { DomainError, notFound } from "../errors";

export async function updateUserAccess(input: UpdateUserStatusInput) {
  const existingUser = await db.user.findUnique({
    where: { id: input.userId },
    select: {
      id: true,
      role: true,
      accessStatus: true,
      canManageComplementar: true,
      canManageExtensao: true,
      canManageEstagio: true,
      canManageUsers: true,
    },
  });

  if (!existingUser) throw notFound("Usuário não encontrado");

  const role = input.role ?? existingUser.role;
  const nextPermissions =
    role === "ADMIN"
      ? {
          canManageComplementar:
            input.canManageComplementar ?? existingUser.canManageComplementar,
          canManageExtensao:
            input.canManageExtensao ?? existingUser.canManageExtensao,
          canManageEstagio:
            input.canManageEstagio ?? existingUser.canManageEstagio,
          canManageUsers: input.canManageUsers ?? existingUser.canManageUsers,
        }
      : EMPTY_ADMIN_PERMISSIONS;

  const willKeepManageUsers =
    role === "ADMIN" &&
    input.status === "APPROVED" &&
    nextPermissions.canManageUsers;

  // Nunca deixa o sistema sem ao menos um gestor de usuários aprovado.
  if (
    existingUser.role === "ADMIN" &&
    existingUser.accessStatus === "APPROVED" &&
    existingUser.canManageUsers &&
    !willKeepManageUsers
  ) {
    const otherManagersCount = await db.user.count({
      where: {
        id: { not: existingUser.id },
        role: "ADMIN",
        accessStatus: "APPROVED",
        canManageUsers: true,
      },
    });

    if (otherManagersCount === 0) {
      throw new DomainError(
        "É necessário manter ao menos um administrador com acesso ao controle de usuários.",
      );
    }
  }

  const user = await db.user.update({
    where: { id: existingUser.id },
    data: {
      accessStatus: input.status,
      reviewedAt: new Date(),
      role,
      ...nextPermissions,
    },
    select: managedUserSelect,
  });

  return toManagedUser(user);
}
