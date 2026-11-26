"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireAdmin } from "@/lib/server/auth";
import {
  listAdminExtensions,
  type AdminExtensionProjectPayload,
  type AdminExtensionStudentRow,
} from "@/lib/server/data/extensions";
import {
  reviewExtensionCertificate,
  reviewExtensionProject,
} from "@/lib/server/services/extensions";
import { idSchema } from "@/lib/schemas/common.schema";
import {
  reviewExtensionCertificateSchema,
  reviewExtensionProjectSchema,
} from "@/lib/schemas/extension.schema";
import { parseOrThrow } from "@/lib/validators/parse";
import type { z } from "zod";

export async function getAdminExtensionsAction(): Promise<
  ActionResult<{ students: AdminExtensionStudentRow[] }>
> {
  return runAction("getAdminExtensionsAction", async () => {
    await requireAdmin("canManageExtensao");
    return listAdminExtensions();
  });
}

export async function reviewExtensionProjectAction(
  projectId: string,
  input: z.input<typeof reviewExtensionProjectSchema>,
): Promise<ActionResult<AdminExtensionProjectPayload>> {
  return runAction("reviewExtensionProjectAction", async () => {
    await requireAdmin("canManageExtensao");
    const id = parseOrThrow(idSchema, projectId, "Parâmetros de rota inválidos.");
    const body = parseOrThrow(reviewExtensionProjectSchema, input);
    return reviewExtensionProject(id, body);
  });
}

export async function reviewExtensionCertificateAction(
  projectId: string,
  input: z.input<typeof reviewExtensionCertificateSchema>,
): Promise<ActionResult<AdminExtensionProjectPayload>> {
  return runAction("reviewExtensionCertificateAction", async () => {
    await requireAdmin("canManageExtensao");
    const id = parseOrThrow(idSchema, projectId, "Parâmetros de rota inválidos.");
    const body = parseOrThrow(reviewExtensionCertificateSchema, input);
    return reviewExtensionCertificate(id, body);
  });
}
