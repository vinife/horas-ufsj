import { db } from "@/lib/db";
import { getDriveClient } from "@/lib/drive";
import { enqueueEmail } from "@/lib/email/queue";
import { studentStatusUpdateEmail } from "@/lib/email/templates";
import {
  buildSubmissionFileName,
  getExtensionNumber,
  getNextSubmissionFileVersion,
  getStudentFolderName,
  uploadToInternshipFolder,
} from "@/lib/internship/submission-files";
import { formatRuleDate, isValidExtensionEnd } from "@/lib/internship/rules";
import { reviewInternshipSubmissionSchema } from "@/lib/schemas/internship.schema";
import { validateFormData } from "@/lib/validators/validate-form-data";
import { validateRouteParams } from "@/lib/validators/validate-request";
import type { InternshipStatus } from "@prisma/client";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  adminInternshipInclude,
  requireInternshipAdmin,
  toAdminInternshipRow,
} from "../_shared";

const routeParamsSchema = z.object({
  id: z.string().trim().min(1),
});

/**
 * Avalia a submissão (termo inicial ou aditivo) enviada pelo aluno.
 *
 * Recebe multipart/form-data:
 * - allow: dados do estágio preenchidos pela coordenação + arquivo assinado.
 *   O arquivo é salvo como nova versão ("final-assinado-coordenacao") e
 *   passa a ser o arquivo vigente da submissão; o estágio fica ACTIVE.
 * - deny: comentário obrigatório; o aluno pode reenviar uma nova versão.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireInternshipAdmin(request);
  if (auth instanceof Response) return auth;

  const params = await context.params;
  const validatedParams = validateRouteParams(params, routeParamsSchema);
  if (validatedParams instanceof Response) return validatedParams;

  const form = await request.formData();
  const validationResult = validateFormData(
    form,
    reviewInternshipSubmissionSchema,
  );
  if (!validationResult.success) {
    return NextResponse.json(
      { error: validationResult.error, issues: validationResult.issues },
      { status: 422 },
    );
  }
  const body = validationResult.data;

  const submission = await db.internshipSubmission.findUnique({
    where: { id: validatedParams.id },
    include: {
      internship: {
        include: { user: { select: { id: true, name: true, email: true } } },
      },
    },
  });

  if (!submission) {
    return NextResponse.json(
      { error: "Submissão não encontrada." },
      { status: 404 },
    );
  }

  if (submission.status !== "PENDING") {
    return NextResponse.json(
      { error: "Esta submissão já foi avaliada." },
      { status: 409 },
    );
  }

  const internship = submission.internship;

  if (body.decision === "allow") {
    // Art. 4º II: o aditivo precisa estender a data de término vigente.
    if (
      submission.kind === "EXTENSION" &&
      !isValidExtensionEnd(internship.end, body.end)
    ) {
      return NextResponse.json(
        {
          error: `A nova data de término do aditivo deve ser posterior a ${formatRuleDate(internship.end!)}.`,
        },
        { status: 422 },
      );
    }

    const version = await getNextSubmissionFileVersion(submission.id);
    const fileName = buildSubmissionFileName({
      kind: submission.kind,
      extensionNumber:
        submission.kind === "EXTENSION"
          ? await getExtensionNumber(internship.id, submission.createdAt)
          : undefined,
      version,
      stage: "ADMIN_SIGNED",
      originalName: body.file.name,
    });

    const drive = await getDriveClient();
    const { fileUrl, fileId } = await uploadToInternshipFolder(
      drive,
      getStudentFolderName(internship.user),
      body.file,
      fileName,
    );

    // Um aditivo não altera a data de início do estágio.
    const nextInternshipStart =
      submission.kind === "INITIAL" || !internship.start
        ? body.start
        : internship.start;

    await db.$transaction([
      db.internshipSubmission.update({
        where: { id: submission.id },
        data: {
          company: body.company,
          supervisor: body.supervisor,
          start: body.start,
          end: body.end,
          fileUrl,
          fileId,
          status: "APPROVED",
          reviewedAt: new Date(),
          feedback: null,
          files: {
            create: {
              version,
              stage: "ADMIN_SIGNED",
              fileName,
              fileUrl,
              fileId,
            },
          },
        },
      }),
      db.internship.update({
        where: { id: internship.id },
        data: {
          status: "ACTIVE",
          company: body.company,
          supervisor: body.supervisor,
          start: nextInternshipStart,
          end: body.end,
          feedback: null,
        },
      }),
    ]);
  } else {
    const nextInternshipStatus: InternshipStatus =
      submission.kind === "INITIAL" ? "REJECTED" : "ACTIVE";

    await db.$transaction([
      db.internshipSubmission.update({
        where: { id: submission.id },
        data: {
          status: "REJECTED",
          reviewedAt: new Date(),
          feedback: body.commentary,
        },
      }),
      db.internship.update({
        where: { id: internship.id },
        data: {
          status: nextInternshipStatus,
          feedback: body.commentary,
        },
      }),
    ]);
  }

  const updated = await db.internship.findUnique({
    where: { id: internship.id },
    include: adminInternshipInclude,
  });

  if (!updated) {
    return NextResponse.json(
      { error: "Estágio não encontrado." },
      { status: 404 },
    );
  }

  if (updated.user.email) {
    const kindLabel =
      submission.kind === "EXTENSION" ? "Termo aditivo" : "Termo de compromisso";
    const { subject, html } = studentStatusUpdateEmail({
      studentName: updated.user.name ?? "aluno(a)",
      itemLabel: "Estágio",
      statusHeadline:
        body.decision === "allow"
          ? `${kindLabel} assinado`
          : `${kindLabel} rejeitado`,
      message:
        body.decision === "allow"
          ? `Seu ${kindLabel.toLowerCase()} foi assinado pela coordenação e já está disponível no sistema. O estágio está ativo.`
          : `Seu ${kindLabel.toLowerCase()} foi rejeitado. Motivo: ${body.commentary}. Corrija e reenvie o arquivo pelo sistema.`,
    });
    await enqueueEmail({ to: updated.user.email, subject, html });
  }

  return NextResponse.json(
    { internship: toAdminInternshipRow(updated) },
    { status: 200 },
  );
}
