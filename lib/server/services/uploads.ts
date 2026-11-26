import "server-only";

import {
  COMPLEMENTAR_HOUR_TYPE_LABELS,
} from "@/lib/constants/complementar-hour-types";
import { audit } from "@/lib/audit/audit";
import { diffChanges } from "@/lib/audit/diff";
import { db } from "@/lib/db";
import {
  ensureChildFolder,
  ensureStudentFolder,
  getDriveClient,
  getDriveFileIdFromUrl,
  getErrorMessage,
  removeFileFromDrive,
} from "@/lib/drive";
import { notifyHourMilestones } from "@/lib/email/hour-milestones";
import { enqueueMail } from "@/lib/email/queue";
import { studentStatusUpdateEmail } from "@/lib/email/templates";
import { getTemplateContent } from "@/lib/email/template-content";
import { enqueueCertificate } from "@/lib/queue";
import type {
  ReviewCertificateInput,
  UploadFormInput,
} from "@/lib/schemas/upload.schema";
import type { SessionPayload } from "@/lib/session";
import type { CertificateSource, Prisma } from "@prisma/client";
import { Readable } from "node:stream";
import { getComplementarHoursLimit } from "../data/uploads";
import { getSetting } from "@/lib/settings/server";
import { DomainError, notFound, unprocessable } from "../errors";
import { createLogger } from "@/lib/logger";

const log = createLogger("Uploads");

const CERTIFICATE_TYPE = "COMPLEMENTAR" as const;
const DRIVE_TYPE_FOLDER = "Complementar";

const QUEUE_FAILURE_FEEDBACK =
  "Erro temporário no servidor de mensageria. A análise automática foi abortada.";

/** Marca a análise automática como falha quando o Redis/BullMQ não aceita o job. */
export async function enqueueCertificateOrFlag(certificateId: string) {
  const enqueued = await enqueueCertificate(certificateId);
  if (enqueued) return;

  log.error("Falha ao enfileirar certificado; pré-análise marcada como falha", { certificateId });
  await db.certificate.update({
    where: { id: certificateId },
    data: { aiStatus: "FAILED", aiFeedback: QUEUE_FAILURE_FEEDBACK },
  });
}

export async function createStudentUpload(
  session: SessionPayload,
  input: UploadFormInput,
) {
  const { file } = input;
  const title = input.title?.trim() || file.name.replace(/\.[^.]+$/, "");
  const hours = input.hours ?? 1;
  if (!Number.isInteger(hours) || hours <= 0) {
    throw new DomainError("Invalid hours");
  }

  const created = await createComplementarCertificate({
    userId: session.sub,
    folderName: session.name ?? session.email?.split("@")[0] ?? session.sub,
    title,
    fileName: file.name,
    mimeType: file.type,
    buffer: Buffer.from(await file.arrayBuffer()),
    source: "UPLOAD",
  });

  await enqueueCertificateOrFlag(created.id);

  return created;
}

export type CreateComplementarCertificateInput = {
  userId: string;
  /** Nome da pasta do aluno no Drive */
  folderName: string;
  title: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  source: CertificateSource;
};

/**
 * Cria um certificado de horas complementares: confere o limite do aluno,
 * salva o arquivo no Drive e grava o Certificate. Não enfileira para a IA —
 * cada origem (tela ou e-mail) decide como tratar falha no enfileiramento.
 */
export async function createComplementarCertificate(
  input: CreateComplementarCertificateInput,
) {
  const title = input.title.trim();
  if (!title) throw new DomainError("Missing title");

  const hoursLimit = await getComplementarHoursLimit();
  if (!Number.isInteger(hoursLimit) || hoursLimit <= 0) {
    throw new DomainError("Invalid hours limit configuration", 500);
  }

  const usage = await db.certificate.aggregate({
    where: {
      userId: input.userId,
      certificatetype: CERTIFICATE_TYPE,
      status: { not: "REJECTED" },
    },
    _sum: { hours: true },
  });
  const usedHours = usage._sum.hours ?? 0;

  if (hoursLimit - usedHours <= 0) {
    throw new DomainError(
      `Limite de ${hoursLimit}h para complementar já foi atingido.`,
    );
  }

  const drive = await getDriveClient();
  const studentFolder = await ensureStudentFolder(drive, input.folderName);
  const typeFolder = await ensureChildFolder(
    drive,
    studentFolder,
    DRIVE_TYPE_FOLDER,
  );

  const uploaded = await drive.files.create({
    requestBody: { name: input.fileName, parents: [typeFolder.id] },
    media: {
      mimeType: input.mimeType || "application/octet-stream",
      body: Readable.from(input.buffer),
    },
    supportsAllDrives: true,
    fields: "id, webViewLink",
  });

  // O arquivo não é tornado público (a política do Workspace da UFSJ bloqueia
  // isso em Shared Drives); ele é servido por app/api/files/certificate/[id].
  return db.$transaction(async (tx) => {
    const created = await tx.certificate.create({
      data: {
        title,
        certificatetype: CERTIFICATE_TYPE,
        fileUrl: uploaded.data.webViewLink ?? "",
        fileId: uploaded.data.id ?? "",
        status: "PENDING",
        source: input.source,
        userId: input.userId,
      } satisfies Prisma.CertificateUncheckedCreateInput,
      select: {
        id: true,
        title: true,
        hours: true,
        status: true,
        fileUrl: true,
        createdAt: true,
      },
    });
    await audit(tx, {
      action: "certificate.create",
      entityType: "Certificate",
      entityId: created.id,
      metadata: { type: CERTIFICATE_TYPE, source: input.source, studentId: input.userId, title },
    });
    return created;
  });
}

export async function deleteStudentUpload(userId: string, certificateId: string) {
  const certificate = await db.certificate.findFirst({
    where: { id: certificateId, userId, certificatetype: CERTIFICATE_TYPE },
    select: { id: true, fileId: true, fileUrl: true, status: true, title: true },
  });

  if (!certificate) throw notFound("Arquivo não encontrado.");

  if (certificate.status === "APPROVED") {
    throw new DomainError("Arquivos aprovados não podem ser excluídos.");
  }

  const driveFileId =
    certificate.fileId || getDriveFileIdFromUrl(certificate.fileUrl);
  if (!driveFileId) {
    throw new DomainError("Arquivo sem ID do Google Drive salvo no banco.", 500);
  }

  try {
    const drive = await getDriveClient();
    await removeFileFromDrive(drive, driveFileId);
  } catch (error) {
    throw new DomainError(
      `Não foi possível remover o arquivo do Google Drive: ${getErrorMessage(error)}`,
      500,
    );
  }

  await db.$transaction(async (tx) => {
    await tx.certificate.delete({ where: { id: certificate.id } });
    await audit(tx, {
      action: "certificate.delete",
      entityType: "Certificate",
      entityId: certificate.id,
      metadata: { type: CERTIFICATE_TYPE, studentId: userId, title: certificate.title, status: certificate.status },
    });
  });
}

export async function reviewComplementarCertificate(
  certificateId: string,
  input: ReviewCertificateInput,
) {
  const current = await db.certificate.findFirst({
    where: {
      id: certificateId,
      certificatetype: CERTIFICATE_TYPE,
      internshipId: null,
    },
    select: {
      id: true,
      userId: true,
      title: true,
      status: true,
      hours: true,
      feedback: true,
      complementarHourType: true,
      user: { select: { email: true, name: true } },
    },
  });

  if (!current) throw notFound("Certificado não encontrado.");

  const approving = input.decision === "allow";

  if (approving) {
    if (!input.complementarHourType) {
      throw unprocessable(
        "Selecione o tipo de horas para aprovar este certificado.",
      );
    }

    const cap = (await getSetting("hours")).types[input.complementarHourType].totalCap;
    if (cap !== null) {
      const usage = await db.certificate.aggregate({
        where: {
          userId: current.userId,
          certificatetype: CERTIFICATE_TYPE,
          complementarHourType: input.complementarHourType,
          status: "APPROVED",
        },
        _sum: { hours: true },
      });
      const usedHours = usage._sum.hours ?? 0;

      if (usedHours + input.hours > cap) {
        throw unprocessable(
          `Limite de ${cap}h para "${COMPLEMENTAR_HOUR_TYPE_LABELS[input.complementarHourType]}" seria excedido (já aprovadas: ${usedHours}h).`,
        );
      }
    }
  }

  const updated = await db.$transaction(async (tx) => {
    const result = await tx.certificate.update({
      where: { id: current.id },
      data: {
        status: approving ? "APPROVED" : "REJECTED",
        hours: input.hours,
        feedback: approving ? null : (input.commentary?.trim() ?? null),
        ...(approving ? { complementarHourType: input.complementarHourType } : {}),
      },
      select: {
        id: true,
        status: true,
        hours: true,
        feedback: true,
        complementarHourType: true,
      },
    });
    await audit(tx, {
      action: "certificate.review",
      entityType: "Certificate",
      entityId: current.id,
      changes: diffChanges(current, result, { fields: ["status", "hours", "feedback", "complementarHourType"] }),
      metadata: { type: CERTIFICATE_TYPE, decision: input.decision, studentId: current.userId },
    });
    return result;
  });

  if (current.user.email) {
    const { subject, html } = studentStatusUpdateEmail({
      studentName: current.user.name ?? "aluno(a)",
      itemLabel: `Complementar: ${current.title}`,
      statusHeadline: approving
        ? "Certificado aprovado"
        : "Certificado recusado",
      message: approving
        ? `Seu certificado "${current.title}" foi aprovado com ${input.hours}h.`
        : `Seu certificado "${current.title}" foi recusado. Motivo: ${updated.feedback ?? "não informado"}.`,
    }, await getTemplateContent("studentStatus"));
    await enqueueMail({ to: current.user.email, subject, html });
  }

  if (approving) {
    await notifyHourMilestones(current.userId);
  }

  return updated;
}
