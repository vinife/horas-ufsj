import { Queue } from "bullmq";
import { redisConnection } from "@/lib/redis-connection";
import { createLogger } from "@/lib/logger";

const log = createLogger("ScheduledEmails");

export const SCHEDULED_EMAILS_QUEUE = "scheduled-emails";

const TIME_ZONE = "America/Sao_Paulo";

export type ScheduledEmailJob = "admin-digest" | "internship-reminders";

const SCHEDULES: Record<ScheduledEmailJob, string> = {
  // RF22: dias úteis às 8h.
  "admin-digest": "0 8 * * 1-5",
  // RF23: todos os dias às 8h, para não perder a abertura de um prazo.
  "internship-reminders": "0 8 * * *",
};

/**
 * Registra (ou atualiza) os agendamentos. O id fixo de cada agendamento faz
 * com que reinícios do servidor não criem execuções duplicadas.
 */
export async function scheduleEmailJobs() {
  const queue = new Queue(SCHEDULED_EMAILS_QUEUE, {
    connection: redisConnection,
  });

  try {
    for (const [name, pattern] of Object.entries(SCHEDULES)) {
      await queue.upsertJobScheduler(
        name,
        { pattern, tz: TIME_ZONE },
        { name, opts: { removeOnComplete: true, removeOnFail: 50 } },
      );
    }
  } finally {
    await queue.close();
  }
}

export async function runScheduledEmailJob(name: string) {
  if (name === "admin-digest") {
    const { sendAdminDigests } = await import("@/lib/email/admin-digest");
    await sendAdminDigests();
    return;
  }
  if (name === "internship-reminders") {
    const { sendInternshipReminders } = await import(
      "@/lib/email/internship-reminders"
    );
    await sendInternshipReminders();
    return;
  }
  log.warn("Tarefa agendada desconhecida", { name });
}
