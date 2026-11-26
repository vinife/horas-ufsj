"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireAdmin } from "@/lib/server/auth";
import {
  listManagedUsers,
  type ManagedUser,
  type ManagedUsersResponse,
} from "@/lib/server/data/users";
import { updateUserAccess } from "@/lib/server/services/users";
import {
  updateUserStatusSchema,
  userListQuerySchema,
} from "@/lib/schemas/user.schema";
import { parseOrThrow } from "@/lib/validators/parse";
import type { z } from "zod";

export async function getUsersAction(
  input: z.input<typeof userListQuerySchema>,
): Promise<ActionResult<ManagedUsersResponse>> {
  return runAction("getUsersAction", async () => {
    await requireAdmin("canManageUsers");
    const query = parseOrThrow(userListQuerySchema, input, "Parâmetros inválidos.");
    return listManagedUsers(query);
  });
}

export async function updateUserAccessAction(
  input: z.input<typeof updateUserStatusSchema>,
): Promise<ActionResult<ManagedUser>> {
  return runAction("updateUserAccessAction", async () => {
    await requireAdmin("canManageUsers");
    return updateUserAccess(parseOrThrow(updateUserStatusSchema, input));
  });
}
