import "server-only";

import { db } from "@/lib/db";
import {
  ensureChildFolder,
  ensureStudentFolder,
  getDriveClient,
} from "@/lib/drive";
import { notifyHourMilestones } from "@/lib/email/hour-milestones";
import { enqueueEmail } from "@/lib/email/queue";
import {
  coordinatorNotificationEmail,
  studentStatusUpdateEmail,
} from "@/lib/email/templates";
import type {
  ExtensionProjectFormInput,
  ReviewExtensionCertificateInput,
  ReviewExtensionProjectInput,
} from "@/lib/schemas/extension.schema";
import type { SessionPayload } from "@/lib/session";
import { Prisma } from "@prisma/client";
import { Readable } from "node:stream";
import {
  adminExtensionInclude,
  getExtensionHoursLimit,
  getExtensionUsedHours,
  toAdminProjectPayload,
  toProjectPayload,
} from "../data/extensions";
import { conflict, DomainError, notFound } from "../errors";
import { enqueueCertificateOrFlag } from "./uploads";

const EXTENSION_DRIVE_FOLDER = "Extensao";

// ---------------------------------------------------------------------------
// Aluno
// ---------------------------------------------------------------------------

export async function createExtensionProject(
  session: SessionPayload,
  input: ExtensionProjectFormInput,
) {
  const created = await db.extensionProject.create({
    data: {
      userId: session.sub,
      title: input.title,
      coordinatorName: input.coordinatorName,
      coordinatorEmail: input.coordinatorEmail,
      coordinatorInstitution: input.coordinatorInstitution,
      workPlan: input.workPlan,
      status: "PENDING",
    },
    include: { certificate: true },
  });

  const { subject, html } = coordinatorNotificationEmail({
    coordinatorName: input.coordinatorName,
    studentName: session.name ?? session.email ?? "um(a) aluno(a)",
    projectTitle: input.title,
  });
  await enqueueEmail({ to: input.coordinatorEmail, subject, html });

  return toProjectPayload(created);
}

export async function resubmitExtensionProject(
  userId: string,
  projectId: string,
  input: ExtensionProjectFormInput,
) {
  const project = await db.extensionProject.findUnique({
    where: { id: projectId },
  });

  if (!project || project.userId !== userId) {
    throw notFound("Projeto de extensão não encontrado.");
  }

  if (project.status !== "REJECTED") {
    throw conflict(
      "Apenas propostas rejeitadas podem ser corrigidas e reenviadas.",
    );
  }

  const updated = await db.extensionProject.update({
    where: { id: project.id },
    data: {
      title: input.title,
      coordinatorName: input.coordinatorName,
      coordinatorEmail: input.coordinatorEmail,
      coordinatorInstitution: input.coordinatorInstitution,
      workPlan: input.workPlan,
      status: "PENDING",
      feedback: null,
    },
    include: { certificate: true },
  });

  return toProjectPayload(updated);
}

/** Pré-condições do envio de certificado (checadas antes de ler o arquivo). */
export async function assertCanUploadExtensionCertificate(
  userId: string,
  projectId: string,
) {
  const project = await db.extensionProject.findUnique({
    where: { id: projectId },
    include: { certificate: true },
  });

  if (!project || project.userId !== userId) {
    throw notFound("Projeto de extensão não encontrado.");
  }

  if (project.status !== "ACTIVE") {
    throw conflict(
      "O certificado só pode ser enviado depois que a proposta for aprovada.",
    );
  }

  if (project.certificate && project.certificate.status !== "REJECTED") {
    throw conflict(
      "Já existe um certificado enviado para este projeto aguardando ou já avaliado.",
    );
  }

  return project;
}

async function uploadExtensionCertificateFile(
  session: SessionPayload,
  file: File,
) {
  const drive = await getDriveClient();
  const folderName =
    session.name ?? session.email?.split("@")[0] ?? session.sub;
  const studentFolder = await ensureStudentFolder(drive, folderName);
  const typeFolder = await ensureChildFolder(
    drive,
    studentFolder,
    EXTENSION_DRIVE_FOLDER,
  );

  const buffer = Buffer.from(await file.arrayBuffer());
  const uploaded = await drive.files.create({
    requestBody: { name: file.name, parents: [typeFolder.id] },
    media: {
      mimeType: file.type || "application/octet-stream",
      body: Readable.from(buffer),
    },
    supportsAllDrives: true,
    fields: "id, webViewLink",
  });

  return {
    fileUrl: uploaded.data.webViewLink ?? "",
    fileId: uploaded.data.id ?? "",
  };
}

export async function uploadExtensionCertificate(
  session: SessionPayload,
  project: Awaited<ReturnType<typeof assertCanUploadExtensionCertificate>>,
  file: File,
) {
  const hoursLimit = await getExtensionHoursLimit();
  const usedHours = await getExtensionUsedHours(session.sub);

  if (usedHours >= hoursLimit) {
    throw new DomainError(
      `Limite de ${hoursLimit}h para extensão já foi atingido.`,
    );
  }

  const { fileUrl, fileId } = await uploadExtensionCertificateFile(
    session,
    file,
  );

  const existingCertificateId = project.certificate?.id;

  const certificate = existingCertificateId
    ? await db.certificate.update({
        where: { id: existingCertificateId },
        data: {
          fileUrl,
          fileId,
          status: "PENDING",
          feedback: null,
          hours: null,
          // Novo arquivo: descarta a análise da IA do arquivo anterior e
          // volta para a fila, como em um envio novo.
          aiStatus: "QUEUED",
          aiDecision: "PENDING",
          aiSuggestedTitle: null,
          aiSuggestedHours: null,
          aiSuggestedHourType: null,
          aiFeedback: null,
          aiRaw: Prisma.DbNull,
        },
      })
    : await db.certificate.create({
        data: {
          title: project.title,
          certificatetype: "EXTENSAO",
          fileUrl,
          fileId,
          status: "PENDING",
          userId: session.sub,
          extensionProjectId: project.id,
        } satisfies Prisma.CertificateUncheckedCreateInput,
      });

  await enqueueCertificateOrFlag(certificate.id);

  const updatedProject = await db.extensionProject.findUniqueOrThrow({
    where: { id: project.id },
    include: { certificate: true },
  });

  return toProjectPayload(updatedProject);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function reviewExtensionProject(
  projectId: string,
  input: ReviewExtensionProjectInput,
) {
  const project = await db.extensionProject.findUnique({
    where: { id: projectId },
  });

  if (!project) throw notFound("Projeto de extensão não encontrado.");
  if (project.status !== "PENDING") {
    throw conflict("Esta proposta já foi avaliada.");
  }

  const approving = input.decision === "allow";
  const commentary = input.commentary?.trim() || null;

  const updated = await db.extensionProject.update({
    where: { id: project.id },
    data: approving
      ? { status: "ACTIVE", feedback: null }
      : { status: "REJECTED", feedback: commentary },
    include: adminExtensionInclude,
  });

  if (updated.user.email) {
    const { subject, html } = studentStatusUpdateEmail({
      studentName: updated.user.name ?? "aluno(a)",
      itemLabel: `Extensão: ${updated.title}`,
      statusHeadline: approving ? "Proposta aprovada" : "Proposta rejeitada",
      message: approving
        ? `Sua proposta de extensão "${updated.title}" foi aprovada. Você já pode enviar o certificado assinado.`
        : `Sua proposta de extensão "${updated.title}" foi rejeitada. Motivo: ${updated.feedback ?? "não informado"}.`,
    });
    await enqueueEmail({ to: updated.user.email, subject, html });
  }

  return toAdminProjectPayload(updated);
}

export async function reviewExtensionCertificate(
  projectId: string,
  input: ReviewExtensionCertificateInput,
) {
  const project = await db.extensionProject.findUnique({
    where: { id: projectId },
    include: { certificate: true },
  });

  if (!project || !project.certificate) {
    throw notFound("Certificado não encontrado.");
  }
  if (project.certificate.status !== "PENDING") {
    throw conflict("Este certificado já foi avaliado.");
  }

  const approving = input.decision === "allow";
  const commentary = input.commentary?.trim() || null;

  if (approving) {
    await db.$transaction([
      db.certificate.update({
        where: { id: project.certificate.id },
        data: { status: "APPROVED", hours: input.hours, feedback: null },
      }),
      db.extensionProject.update({
        where: { id: project.id },
        data: { status: "COMPLETED" },
      }),
    ]);
  } else {
    await db.certificate.update({
      where: { id: project.certificate.id },
      data: { status: "REJECTED", feedback: commentary },
    });
  }

  const updated = await db.extensionProject.findUniqueOrThrow({
    where: { id: project.id },
    include: adminExtensionInclude,
  });

  if (updated.user.email) {
    const { subject, html } = studentStatusUpdateEmail({
      studentName: updated.user.name ?? "aluno(a)",
      itemLabel: `Extensão: ${updated.title}`,
      statusHeadline: approving
        ? "Certificado aprovado"
        : "Certificado rejeitado",
      message: approving
        ? `O certificado de "${updated.title}" foi aprovado com ${input.hours}h concedidas.`
        : `O certificado de "${updated.title}" foi rejeitado. Motivo: ${updated.certificate?.feedback ?? "não informado"}.`,
    });
    await enqueueEmail({ to: updated.user.email, subject, html });
  }

  if (approving) {
    await notifyHourMilestones(project.userId);
  }

  return toAdminProjectPayload(updated);
}
