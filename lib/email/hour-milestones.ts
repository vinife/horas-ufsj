import { db } from "@/lib/db";
import { enqueueEmail } from "@/lib/email/queue";
import { hourMilestoneEmail } from "@/lib/email/templates";
import {
  computeHourTotals,
  DEFAULT_MILESTONE_LIMITS,
  reachedMilestones,
  type HourTotals,
  type MilestoneKind,
  type MilestoneLimits,
} from "@/lib/hour-milestones/rules";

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
  const config = await db.systemConfig.findUnique({
    where: { id: "current_config" },
    select: { complementarLimit: true, extensaoLimit: true },
  });

  return {
    complementar:
      config?.complementarLimit ?? DEFAULT_MILESTONE_LIMITS.complementar,
    extensao: config?.extensaoLimit ?? DEFAULT_MILESTONE_LIMITS.extensao,
    estagio: DEFAULT_MILESTONE_LIMITS.estagio,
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
        });
        await enqueueEmail({ to: admin.email, subject, html });
      }
    }
  } catch (error) {
    console.error("[HourMilestones] Falha ao processar marcos:", error);
  }
}
