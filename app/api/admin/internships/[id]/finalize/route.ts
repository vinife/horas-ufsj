import { db } from "@/lib/db";
import { enqueueEmail } from "@/lib/email/queue";
import { studentStatusUpdateEmail } from "@/lib/email/templates";
import {
  canComplete,
  canTerminateEarly,
  formatRuleDate,
} from "@/lib/internship/rules";
import { finalizeInternshipSchema } from "@/lib/schemas/internship.schema";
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
  toAdminInternshipRow,
} from "../../_shared";

const routeParamsSchema = z.object({
  id: z.string().trim().min(1),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireInternshipAdmin(request);
  if (auth instanceof Response) return auth;

  const params = await context.params;
  const validatedParams = validateRouteParams(params, routeParamsSchema);
  if (validatedParams instanceof Response) return validatedParams;

  const body = await validateJsonRequest(request, finalizeInternshipSchema);
  if (body instanceof Response) return body;

  const internship = await db.internship.findUnique({
    where: { id: validatedParams.id },
  });

  if (!internship) {
    return NextResponse.json(
      { error: "Estágio não encontrado." },
      { status: 404 },
    );
  }

  if (internship.status !== "ACTIVE") {
    return NextResponse.json(
      { error: "Apenas estágios ativos podem ser finalizados." },
      { status: 409 },
    );
  }

  if (body.status === "COMPLETED" && !canComplete(internship.end)) {
    return NextResponse.json(
      {
        error: internship.end
          ? `O estágio só pode ser concluído a partir de ${formatRuleDate(internship.end)}. Para finalizar antes, use o encerramento antecipado.`
          : "O estágio não possui data de término definida.",
      },
      { status: 409 },
    );
  }

  if (body.status === "TERMINATED" && !canTerminateEarly(internship.end)) {
    return NextResponse.json(
      {
        error:
          "A data de término já foi atingida. Conclua o estágio em vez de encerrá-lo antecipadamente.",
      },
      { status: 409 },
    );
  }

  const updated = await db.internship.update({
    where: { id: internship.id },
    data: { status: body.status, finalizedAt: new Date() },
    include: adminInternshipInclude,
  });

  if (updated.user.email) {
    const statusLabel =
      body.status === "COMPLETED" ? "Estágio concluído" : "Estágio encerrado";
    const { subject, html } = studentStatusUpdateEmail({
      studentName: updated.user.name ?? "aluno(a)",
      itemLabel: "Estágio",
      statusHeadline: statusLabel,
      message: `Seu estágio foi marcado como "${statusLabel.toLowerCase()}" pela coordenação.`,
    });
    await enqueueEmail({ to: updated.user.email, subject, html });
  }

  return NextResponse.json(
    { internship: toAdminInternshipRow(updated) },
    { status: 200 },
  );
}
