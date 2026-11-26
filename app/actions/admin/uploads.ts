"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireAdmin } from "@/lib/server/auth";
import {
  listAdminUploads,
  type AdminUploadsResponse,
} from "@/lib/server/data/uploads";
import { reviewComplementarCertificate } from "@/lib/server/services/uploads";
import { idSchema } from "@/lib/schemas/common.schema";
import {
  reviewCertificateSchema,
  uploadSearchQuerySchema,
  type ReviewCertificateInput,
} from "@/lib/schemas/upload.schema";
import { parseOrThrow } from "@/lib/validators/parse";
import type { z } from "zod";

export async function getAdminUploadsAction(
  input: z.input<typeof uploadSearchQuerySchema>,
): Promise<ActionResult<AdminUploadsResponse>> {
  return runAction("getAdminUploadsAction", async () => {
    await requireAdmin("canManageComplementar");
    const query = parseOrThrow(
      uploadSearchQuerySchema,
      input,
      "Parâmetros inválidos.",
    );
    return listAdminUploads(query);
  });
}

export async function reviewCertificateAction(
  certificateId: string,
  input: z.input<typeof reviewCertificateSchema>,
): Promise<
  ActionResult<Awaited<ReturnType<typeof reviewComplementarCertificate>>>
> {
  return runAction("reviewCertificateAction", async () => {
    await requireAdmin("canManageComplementar");
    const id = parseOrThrow(idSchema, certificateId, "Parâmetros de rota inválidos.");
    const body: ReviewCertificateInput = parseOrThrow(
      reviewCertificateSchema,
      input,
    );
    return reviewComplementarCertificate(id, body);
  });
}
