import { db } from "@/lib/db";
import {
  ensureChildFolder,
  ensureStudentFolder,
  type getDriveClient,
} from "@/lib/drive";
import type {
  InternshipFileStage,
  InternshipSubmissionKind,
} from "@prisma/client";
import { Readable } from "node:stream";

export const INTERNSHIP_DRIVE_FOLDER = "Estagio";

type DriveClient = Awaited<ReturnType<typeof getDriveClient>>;

/**
 * Nome da pasta do aluno no Drive. Precisa coincidir entre uploads feitos
 * pelo próprio aluno (a partir da sessão) e pela coordenação (a partir do
 * registro do usuário), para que todas as versões fiquem na mesma pasta.
 */
export function getStudentFolderName(student: {
  id: string;
  name?: string | null;
  email?: string | null;
}) {
  return student.name ?? student.email?.split("@")[0] ?? student.id;
}

export async function uploadToInternshipFolder(
  drive: DriveClient,
  studentFolderName: string,
  file: File,
  fileName: string,
) {
  const studentFolder = await ensureStudentFolder(drive, studentFolderName);
  const typeFolder = await ensureChildFolder(
    drive,
    studentFolder,
    INTERNSHIP_DRIVE_FOLDER,
  );

  const arrayBuffer = await file.arrayBuffer();
  const stream = Readable.from(Buffer.from(arrayBuffer));

  const uploaded = await drive.files.create({
    requestBody: {
      name: fileName,
      parents: [typeFolder.id],
    },
    media: {
      mimeType: file.type || "application/octet-stream",
      body: stream,
    },
    supportsAllDrives: true,
    fields: "id, webViewLink",
  });

  // O arquivo não é tornado público: ele é servido pelas rotas em
  // app/api/files/*, que baixam os bytes com a conta de serviço e aplicam
  // o controle de acesso da aplicação.
  return {
    fileUrl: uploaded.data.webViewLink ?? "",
    fileId: uploaded.data.id ?? "",
  };
}

function getFileExtension(originalName: string) {
  const match = /\.[a-z0-9]+$/i.exec(originalName);
  return match ? match[0].toLowerCase() : "";
}

/**
 * Sufixo que identifica em que etapa do fluxo a versão foi gerada:
 * - v1-enviado-aluno: primeiro envio do aluno
 * - vN-reenviado-aluno: correções enviadas pelo aluno após negação
 * - vN-final-assinado-coordenacao: versão final assinada pela coordenação
 */
export function getSubmissionFileVersionSuffix(
  version: number,
  stage: InternshipFileStage,
) {
  if (stage === "ADMIN_SIGNED") {
    return `v${version}-final-assinado-coordenacao`;
  }
  return version === 1
    ? `v${version}-enviado-aluno`
    : `v${version}-reenviado-aluno`;
}

export function buildSubmissionFileName({
  kind,
  extensionNumber,
  version,
  stage,
  originalName,
}: {
  kind: InternshipSubmissionKind;
  extensionNumber?: number;
  version: number;
  stage: InternshipFileStage;
  originalName: string;
}) {
  const baseName =
    kind === "EXTENSION"
      ? `Termo-Aditivo${extensionNumber ? `-${extensionNumber}` : ""}`
      : "Termo-de-Compromisso";

  return `${baseName}_${getSubmissionFileVersionSuffix(version, stage)}${getFileExtension(originalName)}`;
}

export async function getNextSubmissionFileVersion(submissionId: string) {
  const latest = await db.internshipSubmissionFile.aggregate({
    where: { submissionId },
    _max: { version: true },
  });
  return (latest._max.version ?? 0) + 1;
}

/**
 * Posição (1-based) de um aditivo entre os aditivos do estágio, usada para
 * diferenciar os arquivos de aditivos distintos no Drive.
 */
export async function getExtensionNumber(
  internshipId: string,
  submissionCreatedAt?: Date,
) {
  const count = await db.internshipSubmission.count({
    where: {
      internshipId,
      kind: "EXTENSION",
      ...(submissionCreatedAt
        ? { createdAt: { lte: submissionCreatedAt } }
        : {}),
    },
  });
  return submissionCreatedAt ? count : count + 1;
}
