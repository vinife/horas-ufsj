import { db } from "@/lib/db";
import { enqueueEmail } from "@/lib/email/queue";
import { studentStatusUpdateEmail } from "@/lib/email/templates";
import {
  getCertificateChecklist,
  isCertificateReady,
  type InternshipRuleDocumentKind,
} from "@/lib/internship/rules";
import { setInternshipHoursSchema } from "@/lib/schemas/internship-document.schema";
import {
  validateJsonRequest,
  validateRouteParams,
} from "@/lib/validators/validate-request";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  adminInternshipInclude,
  requireInternshipAdmin,
  resolveInternshipHoursFile,
  toAdminInternshipRow,
} from "../../_shared";

const routeParamsSchema = z.object({
  id: z.string().trim().min(1),
});

const CHECKLIST_LABELS: Record<InternshipRuleDocumentKind, string> = {
  PARTIAL_REPORT: "Relatórios parciais",
  COMPLETION_TERM: "Termo de Realização do Estágio",
  FINAL_REPORT: "Relatório final",
  TERMINATION_TERM: "Termo de Rescisão",
};

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireInternshipAdmin(request);
  if (auth instanceof Response) return auth;

  const params = await context.params;
  const validatedParams = validateRouteParams(params, routeParamsSchema);
  if (validatedParams instanceof Response) return validatedParams;

  const body = await validateJsonRequest(request, setInternshipHoursSchema);
  if (body instanceof Response) return body;

  const internship = await db.internship.findUnique({
    where: { id: validatedParams.id },
    select: {
      id: true,
      userId: true,
      company: true,
      status: true,
      start: true,
      end: true,
      finalizedAt: true,
      documents: { select: { kind: true, status: true } },
    },
  });

  if (!internship) {
    return NextResponse.json(
      { error: "Estágio não encontrado." },
      { status: 404 },
    );
  }

  if (internship.status !== "COMPLETED" && internship.status !== "TERMINATED") {
    return NextResponse.json(
      {
        error:
          "Apenas estágios concluídos ou encerrados podem ter horas definidas.",
      },
      { status: 409 },
    );
  }

  // Art. 5º II: o certificado só é emitido após a aprovação dos relatórios.
  if (!isCertificateReady(internship)) {
    const missing = getCertificateChecklist(internship)
      .filter((item) => item.approved < item.required)
      .map((item) =>
        item.required > 1
          ? `${CHECKLIST_LABELS[item.kind]} (${item.approved}/${item.required})`
          : CHECKLIST_LABELS[item.kind],
      );
    return NextResponse.json(
      {
        error: `Para definir as horas, aprove antes: ${missing.join(", ")}.`,
      },
      { status: 409 },
    );
  }

  let file: { fileUrl: string; fileId: string };
  try {
    file = await resolveInternshipHoursFile(internship.id);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível resolver o arquivo do certificado.",
      },
      { status: 500 },
    );
  }

  await db.certificate.upsert({
    where: { internshipId: internship.id },
    update: {
      hours: body.hours,
      fileUrl: file.fileUrl,
      fileId: file.fileId,
    },
    create: {
      userId: internship.userId,
      internshipId: internship.id,
      title: `Horas de estágio — ${internship.company ?? "empresa não informada"}`,
      certificatetype: "COMPLEMENTAR",
      status: "APPROVED",
      hours: body.hours,
      complementarHourType: null,
      fileUrl: file.fileUrl,
      fileId: file.fileId,
    },
  });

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
    const { subject, html } = studentStatusUpdateEmail({
      studentName: updated.user.name ?? "aluno(a)",
      itemLabel: "Estágio",
      statusHeadline: "Horas complementares concedidas",
      message: `Seu estágio concedeu ${body.hours}h complementares.`,
    });
    await enqueueEmail({ to: updated.user.email, subject, html });
  }

  return NextResponse.json(
    { internship: toAdminInternshipRow(updated) },
    { status: 200 },
  );
}
