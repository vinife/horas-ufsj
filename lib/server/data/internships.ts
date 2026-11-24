import "server-only";

import { db } from "@/lib/db";
import type { InternshipSearchQueryInput } from "@/lib/schemas/internship.schema";
import type {
  Certificate,
  Internship,
  InternshipDocument,
  InternshipSubmission,
  InternshipSubmissionFile,
  Prisma,
  User,
} from "@prisma/client";
import type { PaginationMeta } from "./uploads";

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

export type AdminInternshipRow = InternshipPayload & {
  userId: string;
  name: string | null;
  email: string;
};

export const internshipPayloadInclude = {
  submissions: { include: { files: true } },
  documents: true,
  certificate: true,
} satisfies Prisma.InternshipInclude;

export const adminInternshipInclude = {
  ...internshipPayloadInclude,
  user: { select: { name: true, email: true } },
} satisfies Prisma.InternshipInclude;

type InternshipWithRelations = Internship & {
  submissions: (InternshipSubmission & {
    files?: InternshipSubmissionFile[];
  })[];
  documents?: InternshipDocument[];
  certificate?: Certificate | null;
};

function toSubmissionFilePayload(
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

function toSubmissionPayload(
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
  internship: InternshipWithRelations,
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

export function toAdminInternshipRow(
  internship: InternshipWithRelations & { user: Pick<User, "name" | "email"> },
): AdminInternshipRow {
  return {
    ...toInternshipPayload(internship),
    userId: internship.userId,
    name: internship.user.name,
    email: internship.user.email,
  };
}

// ---------------------------------------------------------------------------
// Aluno
// ---------------------------------------------------------------------------

export async function findStudentInternship(userId: string) {
  return db.internship.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: internshipPayloadInclude,
  });
}

export async function getStudentInternship(userId: string) {
  const internship = await findStudentInternship(userId);
  return { internship: internship ? toInternshipPayload(internship) : null };
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

function compareStrings(a: string | null, b: string | null) {
  const left = (a ?? "").toLocaleLowerCase("pt-BR");
  const right = (b ?? "").toLocaleLowerCase("pt-BR");
  return left.localeCompare(right, "pt-BR");
}

const STATUS_TIER: Record<AdminInternshipRow["status"], number> = {
  PENDING: 0,
  ACTIVE: 1,
  REJECTED: 2,
  COMPLETED: 2,
  TERMINATED: 2,
};

type InternshipSortKey = {
  status: AdminInternshipRow["status"];
  createdAt: Date;
  name: string | null;
};

/**
 * PENDING primeiro, depois ACTIVE, depois o resto (REJECTED/COMPLETED/
 * TERMINATED); dentro do mesmo grupo, mais antigo primeiro e depois nome.
 */
function compareInternshipRows(
  a: InternshipSortKey,
  b: InternshipSortKey,
) {
  return (
    STATUS_TIER[a.status] - STATUS_TIER[b.status] ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    compareStrings(a.name, b.name)
  );
}

export async function listAdminInternships(
  query: InternshipSearchQueryInput,
): Promise<{ students: AdminInternshipRow[]; meta: PaginationMeta }> {
  const search = query.q.trim();
  const { page, pageSize } = query;
  const skip = (page - 1) * pageSize;

  const where: Prisma.InternshipWhereInput = {};
  if (search) {
    where.user = {
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ],
    };
  }

  const internships = await db.internship.findMany({
    where,
    include: adminInternshipInclude,
  });

  const sorted = [...internships].sort((a, b) =>
    compareInternshipRows(
      { status: a.status, createdAt: a.createdAt, name: a.user.name },
      { status: b.status, createdAt: b.createdAt, name: b.user.name },
    ),
  );

  const totalItems = sorted.length;

  return {
    students: sorted.slice(skip, skip + pageSize).map(toAdminInternshipRow),
    meta: {
      totalItems,
      totalPages: Math.ceil(totalItems / pageSize),
      currentPage: page,
      pageSize,
    },
  };
}
