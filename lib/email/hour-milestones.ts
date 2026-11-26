import { db } from "@/lib/db";
import { enqueueMail } from "@/lib/email/queue";
import { hourMilestoneEmail } from "@/lib/email/templates";
import { getTemplateContent } from "@/lib/email/template-content";
import { estagioCapOf } from "@/lib/settings/definitions/hours";
import { getSetting } from "@/lib/settings/server";
import {
  computeHourTotals,
  reachedMilestones,
  type HourTotals,
  type MilestoneKind,
  type MilestoneLimits,
} from "@/lib/hour-milestones/rules";
import { createLogger } from "@/lib/logger";

const log = createLogger("HourMilestones");

type NotifiedField =
  | "complementarCompletedNotifiedAt"
  | "extensaoCompletedNotifiedAt"
  | "estagioCapNotifiedAt";

type PermissionField =
  | "canManageComplementar"
  | "canManageExtensao"
  | "canManageEstagio";

const MILESTONE_FIELDS: Record<
  MilestoneKind,
  {
    notified: NotifiedField;
    permission: PermissionField;
    total: keyof HourTotals;
  }
> = {
  COMPLEMENTAR: {
    notified: "complementarCompletedNotifiedAt",
    permission: "canManageComplementar",
    total: "complementar",
  },
  EXTENSAO: {
    notified: "extensaoCompletedNotifiedAt",
    permission: "canManageExtensao",
    total: "extensao",
  },
  ESTAGIO: {
    notified: "estagioCapNotifiedAt",
    permission: "canManageEstagio",
    total: "estagio",
  },
};

async function getMilestoneLimits(): Promise<MilestoneLimits> {
  const hours = await getSetting("hours");
  return {
    complementar: hours.complementarLimit,
    extensao: hours.extensaoLimit,
    estagio: estagioCapOf(hours),
  };
}

/**
 * Avisa os responsáveis de cada tipo de hora quando o aluno completa o total
 * exigido (Complementares/Extensão) ou atinge o teto de Estágio. Cada aviso
 * sai uma única vez por aluno: a data gravada no User é a trava. Nunca lança —
 * falhas ficam só no log, sem afetar a request que disparou o evento.
 */
export async function notifyHourMilestones(userId: string) {
  try {
    const student = await db.user.findUnique({
      where: { id: userId },
      select: {
        name: true,
        email: true,
        complementarCompletedNotifiedAt: true,
        extensaoCompletedNotifiedAt: true,
        estagioCapNotifiedAt: true,
      },
    });
    if (!student) return;

    const pendingKinds = (
      Object.keys(MILESTONE_FIELDS) as MilestoneKind[]
    ).filter((kind) => student[MILESTONE_FIELDS[kind].notified] === null);
    if (pendingKinds.length === 0) return;

    const [limits, certificates] = await Promise.all([
      getMilestoneLimits(),
      db.certificate.findMany({
        where: { userId, status: "APPROVED" },
        select: {
          certificatetype: true,
          status: true,
          hours: true,
          internshipId: true,
          extensionProjectId: true,
        },
      }),
    ]);

    const totals = computeHourTotals(certificates, limits.estagio);
    const reached = reachedMilestones(totals, limits).filter((kind) =>
      pendingKinds.includes(kind),
    );

    for (const kind of reached) {
      const fields = MILESTONE_FIELDS[kind];

      // Update condicional: só quem efetivamente marcou o aviso envia,
      // evitando duplicidade entre requests concorrentes.
      const claimed = await db.user.updateMany({
        where: { id: userId, [fields.notified]: null },
        data: { [fields.notified]: new Date() },
      });
      if (claimed.count !== 1) continue;

      const admins = await db.user.findMany({
        where: {
          role: "ADMIN",
          accessStatus: "APPROVED",
          [fields.permission]: true,
        },
        select: { name: true, email: true },
      });

      for (const admin of admins) {
        const { subject, html } = hourMilestoneEmail({
          adminName: admin.name ?? "responsável",
          studentName: student.name ?? "aluno(a)",
          studentEmail: student.email,
          kind,
          totalHours: totals[fields.total],
          limitHours: limits[fields.total],
        }, await getTemplateContent("hourMilestone"));
        await enqueueMail({ to: admin.email, subject, html });
      }
    }
  } catch (error) {
    log.error("Falha ao processar marcos de horas", { error });
  }
}
