import "server-only";

import { audit } from "@/lib/audit/audit";
import { diffChanges } from "@/lib/audit/diff";
import { db } from "@/lib/db";
import {
  ensureChildFolder,
  ensureStudentFolder,
  getDriveClient,
} from "@/lib/drive";
import { notifyHourMilestones } from "@/lib/email/hour-milestones";
import { enqueueMail } from "@/lib/email/queue";
import {
  coordinatorNotificationEmail,
  studentStatusUpdateEmail,
} from "@/lib/email/templates";
import { getTemplateContent } from "@/lib/email/template-content";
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

/** Campos do projeto registrados na auditoria (antes → depois). */
const PROJECT_FIELDS = [
  "title",
  "coordinatorName",
  "coordinatorEmail",
  "coordinatorInstitution",
  "workPlan",
  "status",
  "feedback",
] as const;

export async function createExtensionProject(
  session: SessionPayload,
  input: ExtensionProjectFormInput,
) {
  const created = await db.$transaction(async (tx) => {
    const project = await tx.extensionProject.create({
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
    await audit(tx, {
      action: "extension.project.create",
      entityType: "ExtensionProject",
      entityId: project.id,
      changes: diffChanges(null, project, { fields: PROJECT_FIELDS }),
      metadata: { studentId: session.sub },
    });
    return project;
  });

  const { subject, html } = coordinatorNotificationEmail({
    coordinatorName: input.coordinatorName,
    studentName: session.name ?? session.email ?? "um(a) aluno(a)",
    projectTitle: input.title,
  }, await getTemplateContent("coordinatorNotification"));
  await enqueueMail({ to: input.coordinatorEmail, subject, html });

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
      "Só projetos recusados podem ser corrigidos e reenviados.",
    );
  }

  const updated = await db.$transaction(async (tx) => {
    const result = await tx.extensionProject.update({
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
    await audit(tx, {
      action: "extension.project.resubmit",
      entityType: "ExtensionProject",
      entityId: project.id,
      changes: diffChanges(project, result, { fields: PROJECT_FIELDS }),
      metadata: { studentId: userId },
    });
    return result;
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

  const certificate = await db.$transaction(async (tx) => {
    const saved = existingCertificateId
    ? await tx.certificate.update({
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
    : await tx.certificate.create({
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
    await audit(tx, {
      action: "extension.certificate.upload",
      entityType: "ExtensionProject",
      entityId: project.id,
      metadata: { certificateId: saved.id, replaced: Boolean(existingCertificateId), studentId: session.sub },
    });
    return saved;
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

  const updated = await db.$transaction(async (tx) => {
    const result = await tx.extensionProject.update({
      where: { id: project.id },
      data: approving
        ? { status: "ACTIVE", feedback: null }
        : { status: "REJECTED", feedback: commentary },
      include: adminExtensionInclude,
    });
    await audit(tx, {
      action: "extension.project.review",
      entityType: "ExtensionProject",
      entityId: project.id,
      changes: diffChanges(project, result, { fields: ["status", "feedback"] }),
      metadata: { decision: input.decision, studentId: project.userId },
    });
    return result;
  });

  if (updated.user.email) {
    const { subject, html } = studentStatusUpdateEmail({
      studentName: updated.user.name ?? "aluno(a)",
      itemLabel: `Extensão: ${updated.title}`,
      statusHeadline: approving ? "Projeto aprovado" : "Projeto recusado",
      message: approving
        ? `Seu projeto de extensão "${updated.title}" foi aprovado. Você já pode enviar o certificado assinado.`
        : `Seu projeto de extensão "${updated.title}" foi recusado. Motivo: ${updated.feedback ?? "não informado"}.`,
    }, await getTemplateContent("studentStatus"));
    await enqueueMail({ to: updated.user.email, subject, html });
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

  const certificateBefore = project.certificate;
  await db.$transaction(async (tx) => {
    const certificate = await tx.certificate.update({
      where: { id: certificateBefore.id },
      data: approving
        ? { status: "APPROVED", hours: input.hours, feedback: null }
        : { status: "REJECTED", feedback: commentary },
    });
    if (approving) {
      await tx.extensionProject.update({
        where: { id: project.id },
        data: { status: "COMPLETED" },
      });
    }
    await audit(tx, {
      action: "extension.certificate.review",
      entityType: "ExtensionProject",
      entityId: project.id,
      changes: {
        ...diffChanges(certificateBefore, certificate, { fields: ["status", "hours", "feedback"] }),
        ...(approving ? diffChanges({ projectStatus: project.status }, { projectStatus: "COMPLETED" }) : {}),
      },
      metadata: { decision: input.decision, certificateId: certificateBefore.id, studentId: project.userId },
    });
  });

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
        : "Certificado recusado",
      message: approving
        ? `O certificado de "${updated.title}" foi aprovado com ${input.hours}h concedidas.`
        : `O certificado de "${updated.title}" foi recusado. Motivo: ${updated.certificate?.feedback ?? "não informado"}.`,
    }, await getTemplateContent("studentStatus"));
    await enqueueMail({ to: updated.user.email, subject, html });
  }

  if (approving) {
    await notifyHourMilestones(project.userId);
  }

  return toAdminProjectPayload(updated);
}
