import { db } from "@/lib/db";
import { enqueueMail } from "@/lib/email/queue";
import {
  adminDigestEmail,
  type AdminDigestSection,
} from "@/lib/email/templates";
import { getTemplateContent } from "@/lib/email/template-content";
import { createLogger } from "@/lib/logger";

const log = createLogger("AdminDigest");

const DAY_MS = 24 * 60 * 60 * 1000;

type DigestPermissions = {
  canManageComplementar: boolean;
  canManageExtensao: boolean;
  canManageEstagio: boolean;
  canManageUsers: boolean;
};

async function complementarSection(since: Date): Promise<AdminDigestSection> {
  const pending = { certificatetype: "COMPLEMENTAR", status: "PENDING" } as const;
  const [newCount, pendingCount] = await Promise.all([
    db.certificate.count({ where: { ...pending, createdAt: { gt: since } } }),
    db.certificate.count({ where: pending }),
  ]);
  return { label: "Horas complementares", newCount, pendingCount };
}

async function extensaoSection(since: Date): Promise<AdminDigestSection> {
  const pendingCertificate = {
    certificatetype: "EXTENSAO",
    status: "PENDING",
  } as const;
  // Proposta reenviada após rejeição volta a PENDING com updatedAt novo.
  const [newProjects, newCertificates, pendingProjects, pendingCertificates] =
    await Promise.all([
      db.extensionProject.count({
        where: { status: "PENDING", updatedAt: { gt: since } },
      }),
      db.certificate.count({
        where: { ...pendingCertificate, createdAt: { gt: since } },
      }),
      db.extensionProject.count({ where: { status: "PENDING" } }),
      db.certificate.count({ where: pendingCertificate }),
    ]);
  return {
    label: "Extensão",
    newCount: newProjects + newCertificates,
    pendingCount: pendingProjects + pendingCertificates,
  };
}

async function estagioSection(since: Date): Promise<AdminDigestSection> {
  // Termo inicial, aditivo ou nova versão de um termo rejeitado: todos geram
  // um arquivo do aluno na submissão em análise.
  const [newSubmissions, newDocuments, pendingInternships, pendingDocuments] =
    await Promise.all([
      db.internshipSubmission.count({
        where: {
          status: "PENDING",
          files: {
            some: { stage: "STUDENT_SUBMITTED", createdAt: { gt: since } },
          },
        },
      }),
      db.internshipDocument.count({
        where: { status: "PENDING", createdAt: { gt: since } },
      }),
      db.internship.count({ where: { status: "PENDING" } }),
      db.internshipDocument.count({ where: { status: "PENDING" } }),
    ]);
  return {
    label: "Estágio",
    newCount: newSubmissions + newDocuments,
    pendingCount: pendingInternships + pendingDocuments,
  };
}

async function usuariosSection(since: Date): Promise<AdminDigestSection> {
  const [newCount, pendingCount] = await Promise.all([
    db.user.count({
      where: { accessStatus: "PENDING", createdAt: { gt: since } },
    }),
    db.user.count({ where: { accessStatus: "PENDING" } }),
  ]);
  return { label: "Solicitações de acesso", newCount, pendingCount };
}

async function buildSections(permissions: DigestPermissions, since: Date) {
  const sections = await Promise.all([
    permissions.canManageComplementar ? complementarSection(since) : null,
    permissions.canManageExtensao ? extensaoSection(since) : null,
    permissions.canManageEstagio ? estagioSection(since) : null,
    permissions.canManageUsers ? usuariosSection(since) : null,
  ]);
  return sections.filter(
    (section): section is AdminDigestSection => section !== null,
  );
}

/**
 * E-mail de novidades dos responsáveis (RF22): cada admin recebe o que chegou
 * nas suas áreas desde o último resumo. Sem novidades, nada é enviado. Falhas
 * de um admin ficam só no log e não impedem o resumo dos demais.
 */
export async function sendAdminDigests(now: Date = new Date()) {
  const admins = await db.user.findMany({
    where: {
      role: "ADMIN",
      accessStatus: "APPROVED",
      OR: [
        { canManageComplementar: true },
        { canManageExtensao: true },
        { canManageEstagio: true },
        { canManageUsers: true },
      ],
    },
    select: {
      id: true,
      name: true,
      email: true,
      adminDigestSentAt: true,
      canManageComplementar: true,
      canManageExtensao: true,
      canManageEstagio: true,
      canManageUsers: true,
    },
  });

  for (const admin of admins) {
    try {
      // Primeiro resumo do admin cobre só o último dia.
      const since =
        admin.adminDigestSentAt ?? new Date(now.getTime() - DAY_MS);
      const sections = await buildSections(admin, since);

      if (sections.some((section) => section.newCount > 0)) {
        const { subject, html } = adminDigestEmail({
          adminName: admin.name ?? "responsável",
          sections,
        }, await getTemplateContent("adminDigest"));
        await enqueueMail({ to: admin.email, subject, html });
      }

      await db.user.update({
        where: { id: admin.id },
        data: { adminDigestSentAt: now },
      });
    } catch (error) {
      log.error("Falha ao montar o resumo do admin", { adminId: admin.id, error });
    }
  }
}
