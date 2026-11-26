"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireStudent } from "@/lib/server/auth";
import {
  getStudentInternship,
  type InternshipPayload,
} from "@/lib/server/data/internships";
import {
  createInternship,
  resubmitInternship,
} from "@/lib/server/services/internships";
import { internshipSubmissionFormDataSchema } from "@/lib/schemas/internship.schema";
import { parseFormDataOrThrow } from "@/lib/validators/parse";

export async function getStudentInternshipAction(): Promise<
  ActionResult<{ internship: InternshipPayload | null }>
> {
  return runAction("getStudentInternshipAction", async () => {
    const session = await requireStudent();
    return getStudentInternship(session.sub);
  });
}

/** Envio inicial do termo de compromisso. `formData` deve conter `file`. */
export async function createInternshipAction(
  formData: FormData,
): Promise<ActionResult<InternshipPayload>> {
  return runAction("createInternshipAction", async () => {
    const session = await requireStudent();
    const { file } = parseFormDataOrThrow(
      internshipSubmissionFormDataSchema,
      formData,
    );
    return createInternship(session, file);
  });
}

/** Nova versão do termo em análise ou pedido de aditivo. `formData` deve conter `file`. */
export async function resubmitInternshipAction(
  formData: FormData,
): Promise<ActionResult<InternshipPayload>> {
  return runAction("resubmitInternshipAction", async () => {
    const session = await requireStudent();
    const { file } = parseFormDataOrThrow(
      internshipSubmissionFormDataSchema,
      formData,
    );
    return resubmitInternship(session, file);
  });
}
