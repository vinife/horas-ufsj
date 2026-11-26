import "server-only";

import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings/server";
import type { UploadSearchQueryInput } from "@/lib/schemas/upload.schema";
import type {
  AiStatus,
  CertificateSource,
  Status,
  ComplementarHourType,
  Prisma,
} from "@prisma/client";

const CERTIFICATE_TYPE = "COMPLEMENTAR" as const;
const CERTIFICATE_REVIEW_DEADLINE_DAYS = 15;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

type SortDir = "asc" | "desc";

// ---------------------------------------------------------------------------
// Aluno
// ---------------------------------------------------------------------------

export type StudentUploadFile = {
  id: string;
  title: string;
  hours: number | null;
  status: Status;
  fileUrl: string;
  createdAt: string;
  feedback: string | null;
  /** Tipo do Anexo I (definido pelo admin ao aprovar). Estágio conta como ESTAGIO_NAO_OBRIGATORIO_TRAINEE. */
  hourType: ComplementarHourType | null;
  /** UPLOAD (tela) ou EMAIL (importado pelo mail-worker) */
  source: CertificateSource;
};

export type StudentUploadsResponse = {
  files: StudentUploadFile[];
  limit: number;
};

/** Total de horas complementares exigido (Configurações → Horas). */
export async function getComplementarHoursLimit() {
  return (await getSetting("hours")).complementarLimit;
}

export async function listStudentUploads(
  userId: string,
  query: Pick<UploadSearchQueryInput, "q">,
): Promise<StudentUploadsResponse> {
  const search = query.q.trim();
  const limit = await getComplementarHoursLimit();

  const where: Prisma.CertificateWhereInput = {
    certificatetype: CERTIFICATE_TYPE,
    userId,
  };
  if (search) {
    where.OR = [{ title: { contains: search, mode: "insensitive" } }];
  }

  const files = await db.certificate.findMany({
    where,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      hours: true,
      status: true,
      fileUrl: true,
      createdAt: true,
      feedback: true,
      complementarHourType: true,
      internshipId: true,
      source: true,
    },
  });

  return {
    files: files.map(({ complementarHourType, internshipId, ...file }) => ({
      ...file,
      createdAt: file.createdAt.toISOString(),
      // Certificado de horas de estágio é criado sem tipo (setInternshipHours).
      hourType:
        complementarHourType ??
        (internshipId ? "ESTAGIO_NAO_OBRIGATORIO_TRAINEE" : null),
    })),
    limit,
  };
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export type DeadlineInfo = {
  deadlineDate: string;
  daysRemaining: number;
  isOverdue: boolean;
};

export type AdminUploadFile = {
  id: string;
  title: string;
  hours: number;
  status: "PENDENTE" | "APROVADO" | "REJEITADO";
  feedback: string | null;
  fileUrl: string;
  createdAt: string;
  deadline: DeadlineInfo | null;
  aiStatus: AiStatus;
  aiDecision: Status | null;
  aiSuggestedTitle: string | null;
  aiSuggestedHours: number | null;
  aiSuggestedHourType: ComplementarHourType | null;
  aiFeedback: string | null;
  complementarHourType: ComplementarHourType | null;
  source: CertificateSource;
};

export type AdminUploadStudent = {
  id: string;
  name: string | null;
  email: string;
  status: "PENDENTE" | "APROVADO";
  deadline: ({ hasPending: true } & DeadlineInfo) | { hasPending: false };
  files: AdminUploadFile[];
};

export type PaginationMeta = {
  totalItems: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
};

export type AdminUploadsResponse = {
  students: AdminUploadStudent[];
  meta: PaginationMeta;
};

function toDisplayStatus(status: Status) {
  if (status === "APPROVED") return "APROVADO" as const;
  if (status === "REJECTED") return "REJEITADO" as const;
  return "PENDENTE" as const;
}

function calculateDeadline(createdAt: Date, nowMs: number): DeadlineInfo {
  const createdAtMs = createdAt.getTime();
  const elapsedDays = Math.floor((nowMs - createdAtMs) / DAY_IN_MS);
  const daysRemaining = CERTIFICATE_REVIEW_DEADLINE_DAYS - elapsedDays;
  const deadlineDate = new Date(
    createdAtMs + CERTIFICATE_REVIEW_DEADLINE_DAYS * DAY_IN_MS,
  );

  return {
    deadlineDate: deadlineDate.toISOString(),
    daysRemaining,
    isOverdue: daysRemaining < 0,
  };
}

function compareStrings(a: string | null, b: string | null, dir: SortDir) {
  const left = (a ?? "").toLocaleLowerCase("pt-BR");
  const right = (b ?? "").toLocaleLowerCase("pt-BR");
  const comparison = left.localeCompare(right, "pt-BR");

  return dir === "asc" ? comparison : -comparison;
}

function compareDates(a: Date, b: Date, dir: SortDir) {
  const comparison = a.getTime() - b.getTime();
  return dir === "asc" ? comparison : -comparison;
}

type UserSortRow = { id: string; name: string | null; email: string };

function compareUsersForDeadline(
  a: UserSortRow,
  b: UserSortRow,
  pendingByUserId: Map<string, Date>,
  dir: SortDir,
) {
  const aPending = pendingByUserId.get(a.id);
  const bPending = pendingByUserId.get(b.id);

  // Alunos com certificados pendentes sempre vêm antes dos já avaliados.
  if (Boolean(aPending) !== Boolean(bPending)) {
    return aPending ? -1 : 1;
  }

  if (aPending && bPending) {
    const deadlineComparison = compareDates(aPending, bPending, dir);
    if (deadlineComparison !== 0) return deadlineComparison;
  }

  const nameComparison = compareStrings(a.name, b.name, dir);
  if (nameComparison !== 0) return nameComparison;

  return compareStrings(a.email, b.email, dir);
}

function buildStatusFilterWhere(
  statusFilter: UploadSearchQueryInput["statusFilter"],
): Prisma.UserWhereInput {
  const base = { certificatetype: CERTIFICATE_TYPE, internshipId: null };

  if (statusFilter === "pending") {
    return { certificados: { some: { ...base, status: "PENDING" } } };
  }

  if (statusFilter === "reviewed") {
    return {
      AND: [
        { certificados: { some: base } },
        { certificados: { none: { ...base, status: "PENDING" } } },
      ],
    };
  }

  return { certificados: { some: base } };
}

export async function listAdminUploads(
  query: UploadSearchQueryInput,
): Promise<AdminUploadsResponse> {
  const search = query.q.trim();
  const { page, pageSize, sortBy, sortDir } = query;
  const skip = (page - 1) * pageSize;

  const userWhere: Prisma.UserWhereInput = buildStatusFilterWhere(
    query.statusFilter,
  );

  if (search) {
    userWhere.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      {
        certificados: {
          some: {
            certificatetype: CERTIFICATE_TYPE,
            internshipId: null,
            title: { contains: search, mode: "insensitive" },
          },
        },
      },
    ];
  }

  const users = await db.user.findMany({
    where: userWhere,
    select: { id: true, name: true, email: true },
  });

  const userIds = users.map((user) => user.id);
  const pendingDeadlines =
    userIds.length > 0
      ? await db.certificate.groupBy({
          by: ["userId"],
          where: {
            userId: { in: userIds },
            certificatetype: CERTIFICATE_TYPE,
            internshipId: null,
            status: "PENDING",
          },
          _min: { createdAt: true },
        })
      : [];

  const pendingByUserId = new Map<string, Date>();
  for (const item of pendingDeadlines) {
    if (item._min.createdAt) {
      pendingByUserId.set(item.userId, item._min.createdAt);
    }
  }

  const sortedUsers = [...users].sort((a, b) => {
    if (sortBy === "name") {
      return (
        compareStrings(a.name, b.name, sortDir) ||
        compareStrings(a.email, b.email, sortDir)
      );
    }

    if (sortBy === "email") {
      return (
        compareStrings(a.email, b.email, sortDir) ||
        compareStrings(a.name, b.name, sortDir)
      );
    }

    return compareUsersForDeadline(a, b, pendingByUserId, sortDir);
  });

  const totalItems = sortedUsers.length;
  const pagedUserIds = sortedUsers
    .slice(skip, skip + pageSize)
    .map((user) => user.id);

  const students = await db.user.findMany({
    where: { id: { in: pagedUserIds } },
    select: {
      id: true,
      name: true,
      email: true,
      certificados: {
        where: { certificatetype: CERTIFICATE_TYPE, internshipId: null },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          hours: true,
          status: true,
          feedback: true,
          fileUrl: true,
          createdAt: true,
          aiStatus: true,
          aiDecision: true,
          aiSuggestedTitle: true,
          aiSuggestedHours: true,
          aiSuggestedHourType: true,
          aiFeedback: true,
          complementarHourType: true,
          source: true,
        },
      },
    },
  });

  const studentsById = new Map(students.map((student) => [student.id, student]));
  const nowMs = Date.now();
  const orderedStudents = pagedUserIds
    .map((id) => studentsById.get(id))
    .filter((student): student is NonNullable<typeof student> =>
      Boolean(student),
    );

  return {
    students: orderedStudents.map((student) => {
      const oldestPending = student.certificados
        .filter((file) => file.status === "PENDING")
        .map((file) => file.createdAt)
        .sort((a, b) => a.getTime() - b.getTime())[0];

      return {
        id: student.id,
        name: student.name,
        email: student.email,
        status: oldestPending ? "PENDENTE" : "APROVADO",
        deadline: oldestPending
          ? { hasPending: true, ...calculateDeadline(oldestPending, nowMs) }
          : { hasPending: false },
        files: student.certificados.map((file) => ({
          id: file.id,
          title: file.title,
          hours: file.hours ?? 0,
          status: toDisplayStatus(file.status),
          feedback: file.feedback,
          fileUrl: file.fileUrl,
          createdAt: file.createdAt.toISOString(),
          deadline:
            file.status === "PENDING"
              ? calculateDeadline(file.createdAt, nowMs)
              : null,
          aiStatus: file.aiStatus,
          aiDecision: file.aiDecision,
          aiSuggestedTitle: file.aiSuggestedTitle,
          aiSuggestedHours: file.aiSuggestedHours,
          aiSuggestedHourType: file.aiSuggestedHourType,
          aiFeedback: file.aiFeedback,
          complementarHourType: file.complementarHourType,
          source: file.source,
        })),
      };
    }),
    meta: {
      totalItems,
      totalPages: Math.ceil(totalItems / pageSize),
      currentPage: page,
      pageSize,
    },
  };
}
