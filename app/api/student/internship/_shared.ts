import { db } from "@/lib/db";
import { getDriveClient } from "@/lib/drive";
import {
  buildSubmissionFileName,
  getExtensionNumber,
  getNextSubmissionFileVersion,
  getStudentFolderName,
  uploadToInternshipFolder,
} from "@/lib/internship/submission-files";
import {
  getExtensionWindowMessage,
  isWithinExtensionWindow,
} from "@/lib/internship/rules";
import { internshipSubmissionFormDataSchema } from "@/lib/schemas/internship.schema";
import { getSession, type SessionPayload } from "@/lib/session";
import { validateFormData } from "@/lib/validators/validate-form-data";
import type {
  Certificate,
  Internship,
  InternshipDocument,
  InternshipSubmission,
  InternshipSubmissionFile,
  Prisma,
} from "@prisma/client";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

export type InternshipSubmissionFilePayload = {
  id: string;
  version: number;
  stage: "STUDENT_SUBMITTED" | "ADMIN_SIGNED";
  fileName: string;
  createdAt: string;
};

export type InternshipSubmissionPayload = {
  id: string;
  kind: "INITIAL" | "EXTENSION";
  company: string | null;
  supervisor: string | null;
  start: string | null;
  end: string | null;
  fileUrl: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  feedback: string | null;
  createdAt: string;
  files: InternshipSubmissionFilePayload[];
};

export type InternshipDocumentPayload = {
  id: string;
  kind:
    | "PARTIAL_REPORT"
    | "COMPLETION_TERM"
    | "FINAL_REPORT"
    | "TERMINATION_TERM";
  status: "PENDING" | "APPROVED" | "REJECTED";
  feedback: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export type InternshipPayload = {
  id: string;
  status: "PENDING" | "REJECTED" | "ACTIVE" | "COMPLETED" | "TERMINATED";
  company: string | null;
  supervisor: string | null;
  start: string | null;
  end: string | null;
  finalizedAt: string | null;
  feedback: string | null;
  submissions: InternshipSubmissionPayload[];
  documents: InternshipDocumentPayload[];
  certificate: { hours: number | null } | null;
};

export const internshipPayloadInclude = {
  submissions: { include: { files: true } },
  documents: true,
  certificate: true,
} satisfies Prisma.InternshipInclude;

export function toSubmissionFilePayload(
  file: InternshipSubmissionFile,
): InternshipSubmissionFilePayload {
  return {
    id: file.id,
    version: file.version,
    stage: file.stage,
    fileName: file.fileName,
    createdAt: file.createdAt.toISOString(),
  };
}

export function toSubmissionPayload(
  submission: InternshipSubmission & { files?: InternshipSubmissionFile[] },
): InternshipSubmissionPayload {
  return {
    id: submission.id,
    kind: submission.kind,
    company: submission.company,
    supervisor: submission.supervisor,
    start: submission.start?.toISOString() ?? null,
    end: submission.end?.toISOString() ?? null,
    fileUrl: submission.fileUrl,
    status: submission.status,
    feedback: submission.feedback,
    createdAt: submission.createdAt.toISOString(),
    files: [...(submission.files ?? [])]
      .sort((a, b) => a.version - b.version)
      .map(toSubmissionFilePayload),
  };
}

export function toDocumentPayload(
  document: InternshipDocument,
): InternshipDocumentPayload {
  return {
    id: document.id,
    kind: document.kind,
    status: document.status,
    feedback: document.feedback,
    createdAt: document.createdAt.toISOString(),
    reviewedAt: document.reviewedAt?.toISOString() ?? null,
  };
}

export function toInternshipPayload(
  internship: Internship & {
    submissions: (InternshipSubmission & {
      files?: InternshipSubmissionFile[];
    })[];
    documents?: InternshipDocument[];
    certificate?: Certificate | null;
  },
): InternshipPayload {
  return {
    id: internship.id,
    status: internship.status,
    company: internship.company,
    supervisor: internship.supervisor,
    start: internship.start?.toISOString() ?? null,
    end: internship.end?.toISOString() ?? null,
    finalizedAt: internship.finalizedAt?.toISOString() ?? null,
    feedback: internship.feedback,
    submissions: [...internship.submissions]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(toSubmissionPayload),
    documents: [...(internship.documents ?? [])]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(toDocumentPayload),
    certificate: internship.certificate
      ? { hours: internship.certificate.hours }
      : null,
  };
}

export async function requireStudentSession(
  request: NextRequest,
): Promise<{ session: SessionPayload } | Response> {
  const sessionId = request.cookies.get("session")?.value;
  if (!sessionId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = await getSession(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "student") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return { session };
}

function getSessionFolderName(session: SessionPayload) {
  return getStudentFolderName({
    id: session.sub,
    name: session.name,
    email: session.email,
  });
}

export async function uploadInternshipFile(
  drive: Awaited<ReturnType<typeof getDriveClient>>,
  session: SessionPayload,
  file: File,
) {
  return uploadToInternshipFolder(
    drive,
    getSessionFolderName(session),
    file,
    file.name,
  );
}

async function findStudentInternship(userId: string) {
  return db.internship.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: internshipPayloadInclude,
  });
}

async function parseSubmissionFile(request: NextRequest) {
  const form = await request.formData();
  const validationResult = validateFormData(
    form,
    internshipSubmissionFormDataSchema,
  );
  if (!validationResult.success) {
    return NextResponse.json(
      { error: validationResult.error, issues: validationResult.issues },
      { status: 422 },
    );
  }
  return validationResult.data.file;
}

export async function GET(request: NextRequest) {
  const auth = await requireStudentSession(request);
  if (auth instanceof Response) return auth;
  const { session } = auth;

  const internship = await findStudentInternship(session.sub);

  return NextResponse.json(
    { internship: internship ? toInternshipPayload(internship) : null },
    { status: 200 },
  );
}

/** Envio inicial do termo de compromisso (somente o arquivo). */
export async function POST(request: NextRequest) {
  const auth = await requireStudentSession(request);
  if (auth instanceof Response) return auth;
  const { session } = auth;

  const existing = await db.internship.findFirst({
    where: {
      userId: session.sub,
      status: { notIn: ["COMPLETED", "TERMINATED"] },
    },
    select: { id: true },
  });

  if (existing) {
    return NextResponse.json(
      {
        error:
          "Você já possui um estágio em andamento ou aguardando revisão.",
      },
      { status: 409 },
    );
  }

  const file = await parseSubmissionFile(request);
  if (file instanceof Response) return file;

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

    return tx.internship.findUniqueOrThrow({
      where: { id: internship.id },
      include: internshipPayloadInclude,
    });
  });

  return NextResponse.json(
    { internship: toInternshipPayload(created) },
    { status: 201 },
  );
}

/**
 * - Estágio ACTIVE: abre um novo pedido de aditivo com o arquivo enviado.
 * - Estágio PENDING/REJECTED: adiciona uma nova versão ao termo em análise,
 *   preservando as versões anteriores.
 */
export async function PATCH(request: NextRequest) {
  const auth = await requireStudentSession(request);
  if (auth instanceof Response) return auth;
  const { session } = auth;

  const internship = await findStudentInternship(session.sub);

  if (!internship) {
    return NextResponse.json(
      { error: "Estágio não encontrado." },
      { status: 404 },
    );
  }

  if (internship.status === "COMPLETED" || internship.status === "TERMINATED") {
    return NextResponse.json(
      {
        error:
          "Este estágio já foi finalizado e não pode ser editado.",
      },
      { status: 409 },
    );
  }

  const file = await parseSubmissionFile(request);
  if (file instanceof Response) return file;

  const drive = await getDriveClient();
  const folderName = getSessionFolderName(session);

  if (internship.status === "ACTIVE") {
    // Art. 4º I: aditivo só entre 4 e 2 semanas antes do término.
    if (!isWithinExtensionWindow(internship.end)) {
      return NextResponse.json(
        {
          error: internship.end
            ? getExtensionWindowMessage(internship.end)
            : "O estágio não possui data de término definida.",
        },
        { status: 409 },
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

      return tx.internship.update({
        where: { id: internship.id },
        data: { status: "PENDING", feedback: null },
        include: internshipPayloadInclude,
      });
    });

    return NextResponse.json(
      { internship: toInternshipPayload(updated) },
      { status: 200 },
    );
  }

  // PENDING ou REJECTED: a submissão em aberto é a mais recente ainda não
  // aprovada (termo inicial ou aditivo).
  const openSubmission = [...internship.submissions]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .find((submission) => submission.status !== "APPROVED");

  if (!openSubmission) {
    console.error(
      `[Internship] Nenhuma submissão em aberto para o estágio ${internship.id}.`,
    );
    return NextResponse.json(
      { error: "Não foi possível localizar a submissão em análise." },
      { status: 500 },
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

    return tx.internship.update({
      where: { id: internship.id },
      data: { status: "PENDING", feedback: null },
      include: internshipPayloadInclude,
    });
  });

  return NextResponse.json(
    { internship: toInternshipPayload(updated) },
    { status: 200 },
  );
}
