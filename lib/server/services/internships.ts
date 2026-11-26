import "server-only";

import { audit, auditOperation } from "@/lib/audit/audit";
import { diffChanges } from "@/lib/audit/diff";
import { db } from "@/lib/db";
import { getDriveClient } from "@/lib/drive";
import { notifyHourMilestones } from "@/lib/email/hour-milestones";
import { enqueueMail } from "@/lib/email/queue";
import { studentStatusUpdateEmail } from "@/lib/email/templates";
import { getTemplateContent } from "@/lib/email/template-content";
import {
  canComplete,
  canTerminateEarly,
  formatRuleDate,
  getCertificateChecklist,
  getDocumentIneligibilityReason,
  getExtensionWindowMessage,
  isCertificateReady,
  isValidExtensionEnd,
  isWithinExtensionWindow,
  type InternshipRuleDocumentKind,
} from "@/lib/internship/rules";
import {
  buildSubmissionFileName,
  getExtensionNumber,
  getNextSubmissionFileVersion,
  getStudentFolderName,
  uploadToInternshipFolder,
} from "@/lib/internship/submission-files";
import type {
  FinalizeInternshipInput,
  ReviewInternshipSubmissionInput,
} from "@/lib/schemas/internship.schema";
import type { ReviewInternshipDocumentInput } from "@/lib/schemas/internship-document.schema";
import type { SessionPayload } from "@/lib/session";
import type {
  InternshipDocumentKind,
  InternshipStatus,
  Prisma,
} from "@prisma/client";
import {
  adminInternshipInclude,
  findStudentInternship,
  internshipPayloadInclude,
  toAdminInternshipRow,
  toDocumentPayload,
  toInternshipPayload,
} from "../data/internships";
import { conflict, DomainError, notFound, unprocessable } from "../errors";
import { createLogger } from "@/lib/logger";

const log = createLogger("Internship");

function getSessionFolderName(session: SessionPayload) {
  return getStudentFolderName({
    id: session.sub,
    name: session.name,
    email: session.email,
  });
}

async function sendInternshipEmail(
  user: { name: string | null; email: string | null },
  statusHeadline: string,
  message: string,
) {
  if (!user.email) return;
  const { subject, html } = studentStatusUpdateEmail({
    studentName: user.name ?? "aluno(a)",
    itemLabel: "Estágio",
    statusHeadline,
    message,
  }, await getTemplateContent("studentStatus"));
  await enqueueMail({ to: user.email, subject, html });
}

// ---------------------------------------------------------------------------
// Aluno
// ---------------------------------------------------------------------------

/** Envio inicial do termo de compromisso (somente o arquivo). */
export async function createInternship(session: SessionPayload, file: File) {
  const existing = await db.internship.findFirst({
    where: {
      userId: session.sub,
      status: { notIn: ["COMPLETED", "TERMINATED"] },
    },
    select: { id: true },
  });

  if (existing) {
    throw conflict(
      "Você já possui um estágio em andamento ou aguardando revisão.",
    );
  }

  const fileName = buildSubmissionFileName({
    kind: "INITIAL",
    version: 1,
    stage: "STUDENT_SUBMITTED",
    originalName: file.name,
  });

  const drive = await getDriveClient();
  const { fileUrl, fileId } = await uploadToInternshipFolder(
    drive,
    getSessionFolderName(session),
    file,
    fileName,
  );

  const created = await db.$transaction(async (tx) => {
    const internship = await tx.internship.create({
      data: {
        userId: session.sub,
        status: "PENDING",
      } satisfies Prisma.InternshipUncheckedCreateInput,
    });

    await tx.internshipSubmission.create({
      data: {
        internshipId: internship.id,
        kind: "INITIAL",
        fileUrl,
        fileId,
        status: "PENDING",
        files: {
          create: {
            version: 1,
            stage: "STUDENT_SUBMITTED",
            fileName,
            fileUrl,
            fileId,
          },
        },
      } satisfies Prisma.InternshipSubmissionUncheckedCreateInput,
    });

    await audit(tx, {
      action: "internship.create",
      entityType: "Internship",
      entityId: internship.id,
      metadata: { studentId: session.sub, kind: "INITIAL" },
    });

    return tx.internship.findUniqueOrThrow({
      where: { id: internship.id },
      include: internshipPayloadInclude,
    });
  });

  return toInternshipPayload(created);
}

/**
 * - Estágio ACTIVE: abre um novo pedido de aditivo com o arquivo enviado.
 * - Estágio PENDING/REJECTED: adiciona uma nova versão ao termo em análise,
 *   preservando as versões anteriores.
 */
export async function resubmitInternship(session: SessionPayload, file: File) {
  const internship = await findStudentInternship(session.sub);

  if (!internship) throw notFound("Estágio não encontrado.");

  if (internship.status === "COMPLETED" || internship.status === "TERMINATED") {
    throw conflict("Este estágio já foi finalizado e não pode ser editado.");
  }

  const drive = await getDriveClient();
  const folderName = getSessionFolderName(session);

  if (internship.status === "ACTIVE") {
    // Art. 4º I: aditivo só entre 4 e 2 semanas antes do término.
    if (!isWithinExtensionWindow(internship.end)) {
      throw conflict(
        internship.end
          ? getExtensionWindowMessage(internship.end)
          : "O estágio não possui data de término definida.",
      );
    }

    const fileName = buildSubmissionFileName({
      kind: "EXTENSION",
      extensionNumber: await getExtensionNumber(internship.id),
      version: 1,
      stage: "STUDENT_SUBMITTED",
      originalName: file.name,
    });
    const { fileUrl, fileId } = await uploadToInternshipFolder(
      drive,
      folderName,
      file,
      fileName,
    );

    const updated = await db.$transaction(async (tx) => {
      await tx.internshipSubmission.create({
        data: {
          internshipId: internship.id,
          kind: "EXTENSION",
          fileUrl,
          fileId,
          status: "PENDING",
          files: {
            create: {
              version: 1,
              stage: "STUDENT_SUBMITTED",
              fileName,
              fileUrl,
              fileId,
            },
          },
        } satisfies Prisma.InternshipSubmissionUncheckedCreateInput,
      });

      await audit(tx, {
        action: "internship.resubmit",
        entityType: "Internship",
        entityId: internship.id,
        changes: diffChanges({ status: internship.status }, { status: "PENDING" }),
        metadata: { studentId: session.sub, kind: "EXTENSION" },
      });

      return tx.internship.update({
        where: { id: internship.id },
        data: { status: "PENDING", feedback: null },
        include: internshipPayloadInclude,
      });
    });

    return toInternshipPayload(updated);
  }

  // PENDING ou REJECTED: a submissão em aberto é a mais recente ainda não
  // aprovada (termo inicial ou aditivo).
  const openSubmission = [...internship.submissions]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .find((submission) => submission.status !== "APPROVED");

  if (!openSubmission) {
    log.error("Nenhuma submissão em aberto para o estágio", { internshipId: internship.id });
    throw new DomainError(
      "Não foi possível localizar a submissão em análise.",
      500,
    );
  }

  const version = await getNextSubmissionFileVersion(openSubmission.id);
  const fileName = buildSubmissionFileName({
    kind: openSubmission.kind,
    extensionNumber:
      openSubmission.kind === "EXTENSION"
        ? await getExtensionNumber(internship.id, openSubmission.createdAt)
        : undefined,
    version,
    stage: "STUDENT_SUBMITTED",
    originalName: file.name,
  });
  const { fileUrl, fileId } = await uploadToInternshipFolder(
    drive,
    folderName,
    file,
    fileName,
  );

  const updated = await db.$transaction(async (tx) => {
    await tx.internshipSubmission.update({
      where: { id: openSubmission.id },
      data: {
        fileUrl,
        fileId,
        status: "PENDING",
        feedback: null,
        reviewedAt: null,
        files: {
          create: {
            version,
            stage: "STUDENT_SUBMITTED",
            fileName,
            fileUrl,
            fileId,
          },
        },
      },
    });

    await audit(tx, {
      action: "internship.resubmit",
      entityType: "Internship",
      entityId: internship.id,
      changes: diffChanges({ status: internship.status }, { status: "PENDING" }),
      metadata: { studentId: session.sub, kind: openSubmission.kind, submissionId: openSubmission.id, version },
    });

    return tx.internship.update({
      where: { id: internship.id },
      data: { status: "PENDING", feedback: null },
      include: internshipPayloadInclude,
    });
  });

  return toInternshipPayload(updated);
}

/** Pré-condições do envio de documento (checadas antes de ler o arquivo). */
export async function findInternshipForDocumentUpload(userId: string) {
  const internship = await db.internship.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      start: true,
      end: true,
      finalizedAt: true,
      documents: { select: { kind: true, status: true } },
    },
  });

  if (!internship) throw notFound("Estágio não encontrado.");
  return internship;
}

export async function uploadInternshipDocument(
  session: SessionPayload,
  internship: Awaited<ReturnType<typeof findInternshipForDocumentUpload>>,
  kind: InternshipDocumentKind,
  file: File,
) {
  // Art. 5º: prazos e condições de cada documento.
  const ineligibilityReason = getDocumentIneligibilityReason(internship, kind);
  if (ineligibilityReason) throw conflict(ineligibilityReason);

  const drive = await getDriveClient();
  const { fileUrl, fileId } = await uploadToInternshipFolder(
    drive,
    getSessionFolderName(session),
    file,
    file.name,
  );

  const created = await db.$transaction(async (tx) => {
    const document = await tx.internshipDocument.create({
      data: {
        internshipId: internship.id,
        kind,
        fileUrl,
        fileId,
        status: "PENDING",
      } satisfies Prisma.InternshipDocumentUncheckedCreateInput,
    });
    await audit(tx, {
      action: "internship.document.upload",
      entityType: "Internship",
      entityId: internship.id,
      metadata: { studentId: session.sub, documentId: document.id, kind },
    });
    return document;
  });

  return toDocumentPayload(created);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

/**
 * Avalia a submissão (termo inicial ou aditivo) enviada pelo aluno.
 * - allow: dados do estágio + arquivo assinado, salvo como nova versão
 *   ("final-assinado-coordenacao"); o estágio fica ACTIVE.
 * - deny: comentário obrigatório; o aluno pode reenviar uma nova versão.
 */
export async function reviewInternshipSubmission(
  submissionId: string,
  input: ReviewInternshipSubmissionInput,
) {
  const submission = await db.internshipSubmission.findUnique({
    where: { id: submissionId },
    include: {
      internship: {
        include: { user: { select: { id: true, name: true, email: true } } },
      },
    },
  });

  if (!submission) throw notFound("Submissão não encontrada.");
  if (submission.status !== "PENDING") {
    throw conflict("Esta submissão já foi avaliada.");
  }

  const internship = submission.internship;

  if (input.decision === "allow") {
    // Art. 4º II: o aditivo precisa estender a data de término vigente.
    if (
      submission.kind === "EXTENSION" &&
      !isValidExtensionEnd(internship.end, input.end)
    ) {
      throw unprocessable(
        `A nova data de término do aditivo deve ser posterior a ${formatRuleDate(internship.end!)}.`,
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
      originalName: input.file.name,
    });

    const drive = await getDriveClient();
    const { fileUrl, fileId } = await uploadToInternshipFolder(
      drive,
      getStudentFolderName(internship.user),
      input.file,
      fileName,
    );

    // Um aditivo não altera a data de início do estágio.
    const nextInternshipStart =
      submission.kind === "INITIAL" || !internship.start
        ? input.start
        : internship.start;

    await db.$transaction([
      db.internshipSubmission.update({
        where: { id: submission.id },
        data: {
          company: input.company,
          supervisor: input.supervisor,
          start: input.start,
          end: input.end,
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
          company: input.company,
          supervisor: input.supervisor,
          start: nextInternshipStart,
          end: input.end,
          feedback: null,
        },
      }),
      auditOperation(db, {
        action: "internship.submission.review",
        entityType: "Internship",
        entityId: internship.id,
        changes: diffChanges(
          internship,
          {
            status: "ACTIVE",
            company: input.company,
            supervisor: input.supervisor,
            start: nextInternshipStart,
            end: input.end,
            feedback: null,
          },
          { fields: ["status", "company", "supervisor", "start", "end", "feedback"] },
        ),
        metadata: { decision: "allow", submissionId: submission.id, kind: submission.kind, studentId: internship.userId },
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
          feedback: input.commentary,
        },
      }),
      db.internship.update({
        where: { id: internship.id },
        data: { status: nextInternshipStatus, feedback: input.commentary },
      }),
      auditOperation(db, {
        action: "internship.submission.review",
        entityType: "Internship",
        entityId: internship.id,
        changes: diffChanges(
          internship,
          { status: nextInternshipStatus, feedback: input.commentary },
          { fields: ["status", "feedback"] },
        ),
        metadata: { decision: "deny", submissionId: submission.id, kind: submission.kind, studentId: internship.userId },
      }),
    ]);
  }

  const updated = await db.internship.findUnique({
    where: { id: internship.id },
    include: adminInternshipInclude,
  });
  if (!updated) throw notFound("Estágio não encontrado.");

  const kindLabel =
    submission.kind === "EXTENSION" ? "Termo aditivo" : "Termo de compromisso";
  await sendInternshipEmail(
    updated.user,
    input.decision === "allow"
      ? `${kindLabel} assinado`
      : `${kindLabel} recusado`,
    input.decision === "allow"
      ? `Seu ${kindLabel.toLowerCase()} foi assinado pela coordenação e já está disponível no sistema. O estágio está ativo.`
      : `Seu ${kindLabel.toLowerCase()} foi recusado. Motivo: ${input.commentary}. Corrija e reenvie o arquivo pelo sistema.`,
  );

  return toAdminInternshipRow(updated);
}

const DOCUMENT_KIND_LABELS: Record<InternshipDocumentKind, string> = {
  PARTIAL_REPORT: "Relatório parcial",
  COMPLETION_TERM: "Termo de realização do estágio",
  FINAL_REPORT: "Relatório final",
  TERMINATION_TERM: "Termo de rescisão",
};

export async function reviewInternshipDocument(
  internshipId: string,
  documentId: string,
  input: ReviewInternshipDocumentInput,
) {
  const document = await db.internshipDocument.findUnique({
    where: { id: documentId },
  });

  if (!document || document.internshipId !== internshipId) {
    throw notFound("Documento não encontrado.");
  }

  const approving = input.decision === "allow";
  const commentary = input.commentary?.trim() || null;

  await db.$transaction(async (tx) => {
    const reviewed = await tx.internshipDocument.update({
      where: { id: document.id },
      data: approving
        ? { status: "APPROVED", reviewedAt: new Date(), feedback: null }
        : { status: "REJECTED", reviewedAt: new Date(), feedback: commentary },
    });
    await audit(tx, {
      action: "internship.document.review",
      entityType: "Internship",
      entityId: internshipId,
      changes: diffChanges(document, reviewed ?? { status: approving ? "APPROVED" : "REJECTED", feedback: commentary }, {
        fields: ["status", "feedback"],
      }),
      metadata: { decision: input.decision, documentId: document.id, kind: document.kind },
    });
  });

  const updated = await db.internship.findUnique({
    where: { id: internshipId },
    include: adminInternshipInclude,
  });
  if (!updated) throw notFound("Estágio não encontrado.");

  const kindLabel = DOCUMENT_KIND_LABELS[document.kind];
  await sendInternshipEmail(
    updated.user,
    approving ? `${kindLabel} aprovado` : `${kindLabel} recusado`,
    approving
      ? `Seu ${kindLabel.toLowerCase()} foi aprovado.`
      : `Seu ${kindLabel.toLowerCase()} foi recusado. Motivo: ${commentary ?? "não informado"}.`,
  );

  return toAdminInternshipRow(updated);
}

const CHECKLIST_LABELS: Record<InternshipRuleDocumentKind, string> = {
  PARTIAL_REPORT: "Relatórios parciais",
  COMPLETION_TERM: "Termo de realização do estágio",
  FINAL_REPORT: "Relatório final",
  TERMINATION_TERM: "Termo de rescisão",
};

/**
 * Escolhe de forma determinística o arquivo que embasa o certificado de
 * horas: relatório final aprovado mais recente, depois termo de realização
 * aprovado mais recente e, por fim, o arquivo da submissão INITIAL.
 */
async function resolveInternshipHoursFile(
  internshipId: string,
): Promise<{ fileUrl: string; fileId: string }> {
  for (const kind of ["FINAL_REPORT", "COMPLETION_TERM"] as const) {
    const document = await db.internshipDocument.findFirst({
      where: { internshipId, kind, status: "APPROVED" },
      orderBy: { createdAt: "desc" },
      select: { fileUrl: true, fileId: true },
    });
    if (document) return document;
  }

  const initialSubmission = await db.internshipSubmission.findFirst({
    where: { internshipId, kind: "INITIAL" },
    select: { fileUrl: true, fileId: true },
  });
  if (initialSubmission) return initialSubmission;

  throw new DomainError(
    `Nenhum arquivo disponível para vincular ao certificado de horas do estágio ${internshipId}.`,
    500,
  );
}

export async function setInternshipHours(internshipId: string, hours: number) {
  const internship = await db.internship.findUnique({
    where: { id: internshipId },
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

  if (!internship) throw notFound("Estágio não encontrado.");

  if (internship.status !== "COMPLETED" && internship.status !== "TERMINATED") {
    throw conflict(
      "Apenas estágios concluídos ou encerrados podem ter horas definidas.",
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
    throw conflict(
      `Para definir as horas, aprove antes: ${missing.join(", ")}.`,
    );
  }

  const file = await resolveInternshipHoursFile(internship.id);

  const previous = await db.certificate.findUnique({
    where: { internshipId: internship.id },
    select: { id: true, hours: true },
  });

  await db.$transaction(async (tx) => {
    const certificate = await tx.certificate.upsert({
      where: { internshipId: internship.id },
      update: { hours, fileUrl: file.fileUrl, fileId: file.fileId },
      create: {
        userId: internship.userId,
        internshipId: internship.id,
        title: `Horas de estágio — ${internship.company ?? "empresa não informada"}`,
        certificatetype: "COMPLEMENTAR",
        status: "APPROVED",
        hours,
        complementarHourType: null,
        fileUrl: file.fileUrl,
        fileId: file.fileId,
      },
    });
    await audit(tx, {
      action: "internship.hours.update",
      entityType: "Internship",
      entityId: internship.id,
      changes: diffChanges({ hours: previous?.hours ?? null }, { hours }),
      metadata: { certificateId: certificate?.id ?? previous?.id ?? null, studentId: internship.userId },
    });
  });

  const updated = await db.internship.findUnique({
    where: { id: internship.id },
    include: adminInternshipInclude,
  });
  if (!updated) throw notFound("Estágio não encontrado.");

  await sendInternshipEmail(
    updated.user,
    "Horas complementares concedidas",
    `Seu estágio concedeu ${hours}h complementares.`,
  );

  await notifyHourMilestones(internship.userId);

  return toAdminInternshipRow(updated);
}

export async function finalizeInternship(
  internshipId: string,
  input: FinalizeInternshipInput,
) {
  const internship = await db.internship.findUnique({
    where: { id: internshipId },
  });

  if (!internship) throw notFound("Estágio não encontrado.");
  if (internship.status !== "ACTIVE") {
    throw conflict("Apenas estágios ativos podem ser finalizados.");
  }

  if (input.status === "COMPLETED" && !canComplete(internship.end)) {
    throw conflict(
      internship.end
        ? `O estágio só pode ser concluído a partir de ${formatRuleDate(internship.end)}. Para finalizar antes, use o encerramento antecipado.`
        : "O estágio não possui data de término definida.",
    );
  }

  if (input.status === "TERMINATED" && !canTerminateEarly(internship.end)) {
    throw conflict(
      "A data de término já foi atingida. Conclua o estágio em vez de encerrá-lo antecipadamente.",
    );
  }

  const updated = await db.$transaction(async (tx) => {
    const result = await tx.internship.update({
      where: { id: internship.id },
      data: { status: input.status, finalizedAt: new Date() },
      include: adminInternshipInclude,
    });
    await audit(tx, {
      action: "internship.finalize",
      entityType: "Internship",
      entityId: internship.id,
      changes: diffChanges({ status: internship.status }, { status: input.status }),
      metadata: { studentId: internship.userId },
    });
    return result;
  });

  const statusLabel =
    input.status === "COMPLETED" ? "Estágio concluído" : "Estágio encerrado";
  await sendInternshipEmail(
    updated.user,
    statusLabel,
    `Seu estágio foi marcado como "${statusLabel.toLowerCase()}" pela coordenação.`,
  );

  return toAdminInternshipRow(updated);
}
