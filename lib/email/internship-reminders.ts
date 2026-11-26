import { db } from "@/lib/db";
import { enqueueMail } from "@/lib/email/queue";
import { studentStatusUpdateEmail } from "@/lib/email/templates";
import { getTemplateContent } from "@/lib/email/template-content";
import { getDueReminders } from "@/lib/internship/reminders";
import { createLogger } from "@/lib/logger";

const log = createLogger("InternshipReminders");

/**
 * Lembretes de prazo do estágio (RF23): janela do Termo Aditivo e relatório
 * parcial. Cada prazo é avisado uma única vez — o registro em
 * InternshipReminder é a trava. Falhas ficam só no log.
 */
export async function sendInternshipReminders(now: Date = new Date()) {
  const internships = await db.internship.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      status: true,
      start: true,
      end: true,
      finalizedAt: true,
      documents: { select: { kind: true, status: true } },
      user: { select: { name: true, email: true } },
    },
  });

  for (const internship of internships) {
    try {
      for (const reminder of getDueReminders(internship, now)) {
        // Insert condicional: só quem efetivamente gravou o lembrete envia,
        // evitando duplicidade entre execuções concorrentes.
        const claimed = await db.internshipReminder.createMany({
          data: [
            {
              internshipId: internship.id,
              kind: reminder.kind,
              dueDate: reminder.dueDate,
            },
          ],
          skipDuplicates: true,
        });
        if (claimed.count !== 1) continue;

        const { subject, html } = studentStatusUpdateEmail({
          studentName: internship.user.name ?? "aluno(a)",
          itemLabel: "Estágio",
          statusHeadline: reminder.headline,
          message: reminder.message,
        }, await getTemplateContent("studentStatus"));
        await enqueueMail({ to: internship.user.email, subject, html });
      }
    } catch (error) {
      log.error("Falha ao processar o lembrete do estágio", { internshipId: internship.id, error });
    }
  }
}
