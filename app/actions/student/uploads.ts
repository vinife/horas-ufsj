"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireStudent } from "@/lib/server/auth";
import {
  listStudentUploads,
  type StudentUploadsResponse,
} from "@/lib/server/data/uploads";
import { deleteStudentUpload } from "@/lib/server/services/uploads";
import { deleteUploadQuerySchema } from "@/lib/schemas/upload.schema";
import { safeSearchQuerySchema } from "@/lib/schemas/common.schema";
import { parseOrThrow } from "@/lib/validators/parse";
import { z } from "zod";

const listQuerySchema = z.object({ q: safeSearchQuerySchema });

export async function getStudentUploadsAction(
  input: { q?: string } = {},
): Promise<ActionResult<StudentUploadsResponse>> {
  return runAction("getStudentUploadsAction", async () => {
    const session = await requireStudent();
    const query = parseOrThrow(listQuerySchema, input, "Parâmetros inválidos.");
    return listStudentUploads(session.sub, query);
  });
}

export async function deleteStudentUploadAction(
  id: string,
): Promise<ActionResult<null>> {
  return runAction("deleteStudentUploadAction", async () => {
    const session = await requireStudent();
    const input = parseOrThrow(deleteUploadQuerySchema, { id });
    await deleteStudentUpload(session.sub, input.id);
    return null;
  });
}
