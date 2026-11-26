"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireAdmin } from "@/lib/server/auth";
import {
  listAdminInternships,
  type AdminInternshipRow,
} from "@/lib/server/data/internships";
import type { PaginationMeta } from "@/lib/server/data/uploads";
import {
  finalizeInternship,
  reviewInternshipDocument,
  reviewInternshipSubmission,
  setInternshipHours,
} from "@/lib/server/services/internships";
import { idSchema } from "@/lib/schemas/common.schema";
import {
  finalizeInternshipSchema,
  internshipSearchQuerySchema,
  reviewInternshipSubmissionSchema,
} from "@/lib/schemas/internship.schema";
import {
  reviewInternshipDocumentSchema,
  setInternshipHoursSchema,
} from "@/lib/schemas/internship-document.schema";
import { parseFormDataOrThrow, parseOrThrow } from "@/lib/validators/parse";
import type { z } from "zod";

const ROUTE_PARAMS_ERROR = "Parâmetros de rota inválidos.";

export async function getAdminInternshipsAction(
  input: z.input<typeof internshipSearchQuerySchema>,
): Promise<
  ActionResult<{ students: AdminInternshipRow[]; meta: PaginationMeta }>
> {
  return runAction("getAdminInternshipsAction", async () => {
    await requireAdmin("canManageEstagio");
    const query = parseOrThrow(
      internshipSearchQuerySchema,
      input,
      "Parâmetros inválidos.",
    );
    return listAdminInternships(query);
  });
}

/**
 * Avalia o termo inicial ou aditivo. `formData` contém `decision` e, ao
 * aprovar, `company`, `supervisor`, `start`, `end` e o arquivo assinado
 * (`file`); ao negar, `commentary`.
 */
export async function reviewInternshipSubmissionAction(
  submissionId: string,
  formData: FormData,
): Promise<ActionResult<AdminInternshipRow>> {
  return runAction("reviewInternshipSubmissionAction", async () => {
    await requireAdmin("canManageEstagio");
    const id = parseOrThrow(idSchema, submissionId, ROUTE_PARAMS_ERROR);
    const body = parseFormDataOrThrow(reviewInternshipSubmissionSchema, formData);
    return reviewInternshipSubmission(id, body);
  });
}

export async function reviewInternshipDocumentAction(
  internshipId: string,
  documentId: string,
  input: z.input<typeof reviewInternshipDocumentSchema>,
): Promise<ActionResult<AdminInternshipRow>> {
  return runAction("reviewInternshipDocumentAction", async () => {
    await requireAdmin("canManageEstagio");
    const ids = {
      internshipId: parseOrThrow(idSchema, internshipId, ROUTE_PARAMS_ERROR),
      documentId: parseOrThrow(idSchema, documentId, ROUTE_PARAMS_ERROR),
    };
    const body = parseOrThrow(reviewInternshipDocumentSchema, input);
    return reviewInternshipDocument(ids.internshipId, ids.documentId, body);
  });
}

export async function setInternshipHoursAction(
  internshipId: string,
  input: z.input<typeof setInternshipHoursSchema>,
): Promise<ActionResult<AdminInternshipRow>> {
  return runAction("setInternshipHoursAction", async () => {
    await requireAdmin("canManageEstagio");
    const id = parseOrThrow(idSchema, internshipId, ROUTE_PARAMS_ERROR);
    const body = parseOrThrow(setInternshipHoursSchema, input);
    return setInternshipHours(id, body.hours);
  });
}

export async function finalizeInternshipAction(
  internshipId: string,
  input: z.input<typeof finalizeInternshipSchema>,
): Promise<ActionResult<AdminInternshipRow>> {
  return runAction("finalizeInternshipAction", async () => {
    await requireAdmin("canManageEstagio");
    const id = parseOrThrow(idSchema, internshipId, ROUTE_PARAMS_ERROR);
    const body = parseOrThrow(finalizeInternshipSchema, input);
    return finalizeInternship(id, body);
  });
}
