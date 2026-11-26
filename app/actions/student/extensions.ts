"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireStudent } from "@/lib/server/auth";
import {
  listStudentExtensions,
  type ExtensionProjectPayload,
} from "@/lib/server/data/extensions";
import {
  createExtensionProject,
  resubmitExtensionProject,
} from "@/lib/server/services/extensions";
import {
  extensionProjectFormSchema,
  type ExtensionProjectFormInput,
} from "@/lib/schemas/extension.schema";
import { idSchema } from "@/lib/schemas/common.schema";
import { parseOrThrow } from "@/lib/validators/parse";

export async function getStudentExtensionsAction(): Promise<
  ActionResult<{ projects: ExtensionProjectPayload[]; limit: number }>
> {
  return runAction("getStudentExtensionsAction", async () => {
    const session = await requireStudent();
    return listStudentExtensions(session.sub);
  });
}

export async function createExtensionProjectAction(
  input: ExtensionProjectFormInput,
): Promise<ActionResult<ExtensionProjectPayload>> {
  return runAction("createExtensionProjectAction", async () => {
    const session = await requireStudent();
    const body = parseOrThrow(extensionProjectFormSchema, input);
    return createExtensionProject(session, body);
  });
}

export async function resubmitExtensionProjectAction(
  projectId: string,
  input: ExtensionProjectFormInput,
): Promise<ActionResult<ExtensionProjectPayload>> {
  return runAction("resubmitExtensionProjectAction", async () => {
    const session = await requireStudent();
    const id = parseOrThrow(idSchema, projectId, "Parâmetros de rota inválidos.");
    const body = parseOrThrow(extensionProjectFormSchema, input);
    return resubmitExtensionProject(session.sub, id, body);
  });
}
