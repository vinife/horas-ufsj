import "server-only";

import { db } from "@/lib/db";
import type { Certificate, ExtensionProject, User } from "@prisma/client";

export type ExtensionCertificatePayload = {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  hours: number | null;
  feedback: string | null;
  createdAt: string;
};

export type ExtensionProjectPayload = {
  id: string;
  title: string;
  coordinatorName: string;
  coordinatorEmail: string;
  coordinatorInstitution: string;
  workPlan: string;
  status: "PENDING" | "ACTIVE" | "REJECTED" | "COMPLETED";
  feedback: string | null;
  createdAt: string;
  updatedAt: string;
  certificate: ExtensionCertificatePayload | null;
};

export type AdminExtensionProjectPayload = ExtensionProjectPayload & {
  userId: string;
  name: string | null;
  email: string;
};

export type AdminExtensionStudentRow = {
  userId: string;
  name: string | null;
  email: string;
  projects: AdminExtensionProjectPayload[];
};

function toCertificatePayload(
  certificate: Certificate,
): ExtensionCertificatePayload {
  return {
    id: certificate.id,
    status: certificate.status,
    hours: certificate.hours,
    feedback: certificate.feedback,
    createdAt: certificate.createdAt.toISOString(),
  };
}

export function toProjectPayload(
  project: ExtensionProject & { certificate?: Certificate | null },
): ExtensionProjectPayload {
  return {
    id: project.id,
    title: project.title,
    coordinatorName: project.coordinatorName,
    coordinatorEmail: project.coordinatorEmail,
    coordinatorInstitution: project.coordinatorInstitution,
    workPlan: project.workPlan,
    status: project.status,
    feedback: project.feedback,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    certificate: project.certificate
      ? toCertificatePayload(project.certificate)
      : null,
  };
}

export function toAdminProjectPayload(
  project: ExtensionProject & {
    user: Pick<User, "name" | "email">;
    certificate?: Certificate | null;
  },
): AdminExtensionProjectPayload {
  return {
    ...toProjectPayload(project),
    userId: project.userId,
    name: project.user.name,
    email: project.user.email,
  };
}

export async function listStudentExtensions(userId: string) {
  const [projects, limit] = await Promise.all([
    db.extensionProject.findMany({
      where: { userId },
      include: { certificate: true },
      orderBy: { createdAt: "desc" },
    }),
    getExtensionHoursLimit(),
  ]);

  return { projects: projects.map(toProjectPayload), limit };
}

export async function getExtensionHoursLimit() {
  const config = await db.systemConfig.findUnique({
    where: { id: "current_config" },
    select: { extensaoLimit: true },
  });

  // O schema.prisma define o padrão como 330
  return config?.extensaoLimit ?? 330;
}

export async function getExtensionUsedHours(userId: string) {
  const usage = await db.certificate.aggregate({
    where: {
      userId,
      certificatetype: "EXTENSAO",
      extensionProjectId: { not: null },
      status: { not: "REJECTED" },
    },
    _sum: { hours: true },
  });

  return usage._sum.hours ?? 0;
}

function compareStrings(a: string | null, b: string | null) {
  const left = (a ?? "").toLocaleLowerCase("pt-BR");
  const right = (b ?? "").toLocaleLowerCase("pt-BR");
  return left.localeCompare(right, "pt-BR");
}

const STATUS_TIER: Record<AdminExtensionProjectPayload["status"], number> = {
  PENDING: 0,
  ACTIVE: 1,
  REJECTED: 2,
  COMPLETED: 2,
};

/**
 * Agrupa projetos por aluno. Alunos com proposta PENDING ou certificado
 * pendente vêm primeiro, depois pela data do projeto mais antigo e pelo nome
 * (pt-BR). Os projetos de cada aluno seguem a mesma ordem.
 */
function groupAndSortByStudent(
  projects: AdminExtensionProjectPayload[],
): AdminExtensionStudentRow[] {
  const byUser = new Map<string, AdminExtensionStudentRow>();

  for (const project of projects) {
    const existing = byUser.get(project.userId);
    if (existing) {
      existing.projects.push(project);
    } else {
      byUser.set(project.userId, {
        userId: project.userId,
        name: project.name,
        email: project.email,
        projects: [project],
      });
    }
  }

  const projectTier = (project: AdminExtensionProjectPayload) =>
    project.status === "ACTIVE" && project.certificate?.status === "PENDING"
      ? 0
      : STATUS_TIER[project.status];

  const rows = [...byUser.values()];
  for (const row of rows) {
    row.projects.sort((a, b) => {
      const tierComparison = projectTier(a) - projectTier(b);
      if (tierComparison !== 0) return tierComparison;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
  }

  rows.sort((a, b) => {
    const tierComparison =
      projectTier(a.projects[0]) - projectTier(b.projects[0]);
    if (tierComparison !== 0) return tierComparison;
    return compareStrings(a.name, b.name);
  });

  return rows;
}

export const adminExtensionInclude = {
  user: { select: { name: true, email: true } },
  certificate: true,
} as const;

export async function listAdminExtensions() {
  const projects = await db.extensionProject.findMany({
    include: adminExtensionInclude,
  });

  return {
    students: groupAndSortByStudent(projects.map(toAdminProjectPayload)),
  };
}
