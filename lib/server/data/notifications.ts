import "server-only";

import type { AdminPermissions } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import type { StudentNotificationCounts } from "@/lib/schemas/student-notification.schema";
import { unauthorized } from "../errors";

export type AdminNotificationCounts = {
  complementar: number;
  extensao: number;
  estagio: number;
  usuarios: number;
};

const REVIEWED = {
  in: ["APPROVED", "REJECTED"] as ("APPROVED" | "REJECTED")[],
};

// Novidades = respostas da coordenação posteriores à última visita do aluno
// em cada aba.
async function countComplementar(userId: string, seenAt: Date) {
  return db.certificate.count({
    where: {
      userId,
      certificatetype: "COMPLEMENTAR",
      internshipId: null,
      status: REVIEWED,
      updatedAt: { gt: seenAt },
    },
  });
}

async function countExtensao(userId: string, seenAt: Date) {
  // Aprovar o certificado também move o projeto para COMPLETED, então conta
  // uma novidade por projeto em vez de somar os dois eventos.
  const projects = await db.extensionProject.findMany({
    where: {
      userId,
      OR: [
        {
          status: { in: ["ACTIVE", "REJECTED", "COMPLETED"] },
          updatedAt: { gt: seenAt },
        },
        { certificate: { status: REVIEWED, updatedAt: { gt: seenAt } } },
      ],
    },
    select: { id: true },
  });
  return projects.length;
}

async function countEstagio(userId: string, seenAt: Date) {
  const [submissions, documents, finalized, hours] = await Promise.all([
    db.internshipSubmission.count({
      where: {
        internship: { userId },
        status: REVIEWED,
        reviewedAt: { gt: seenAt },
      },
    }),
    db.internshipDocument.count({
      where: {
        internship: { userId },
        status: REVIEWED,
        reviewedAt: { gt: seenAt },
      },
    }),
    db.internship.count({
      where: {
        userId,
        status: { in: ["COMPLETED", "TERMINATED"] },
        updatedAt: { gt: seenAt },
      },
    }),
    db.certificate.count({
      where: {
        userId,
        internshipId: { not: null },
        updatedAt: { gt: seenAt },
      },
    }),
  ]);
  return submissions + documents + finalized + hours;
}

export async function getStudentNotificationCounts(
  userId: string,
): Promise<StudentNotificationCounts> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      studentSeenComplementarAt: true,
      studentSeenExtensaoAt: true,
      studentSeenEstagioAt: true,
    },
  });

  if (!user) throw unauthorized();

  const [complementar, extensao, estagio] = await Promise.all([
    countComplementar(userId, user.studentSeenComplementarAt),
    countExtensao(userId, user.studentSeenExtensaoAt),
    countEstagio(userId, user.studentSeenEstagioAt),
  ]);

  return { complementar, extensao, estagio };
}

/** Pendências por aba, contadas apenas nas áreas que o admin pode gerenciar. */
export async function getAdminNotificationCounts(
  permissions: AdminPermissions,
): Promise<AdminNotificationCounts> {
  const [complementar, extensao, estagio, usuarios] = await Promise.all([
    permissions.canManageComplementar
      ? db.certificate.count({
          where: { certificatetype: "COMPLEMENTAR", status: "PENDING" },
        })
      : 0,
    permissions.canManageExtensao
      ? db.certificate.count({
          where: { certificatetype: "EXTENSAO", status: "PENDING" },
        })
      : 0,
    permissions.canManageEstagio
      ? Promise.all([
          db.internship.count({ where: { status: "PENDING" } }),
          db.internshipDocument.count({ where: { status: "PENDING" } }),
        ]).then(([internships, documents]) => internships + documents)
      : 0,
    permissions.canManageUsers
      ? db.user.count({ where: { accessStatus: "PENDING" } })
      : 0,
  ]);

  return { complementar, extensao, estagio, usuarios };
}
