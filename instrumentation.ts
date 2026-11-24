import type { OutgoingEmail } from "@/lib/email/gmail-client";

/**
 * Next.js instrumentation hook — roda uma única vez quando o servidor sobe
 * (https://nextjs.org/docs/app/guides/instrumentation). Usado aqui pra
 * iniciar o worker do BullMQ que consome a fila "emails" dentro do próprio
 * processo do `next start`, sem precisar de um container/processo separado.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { Worker } = await import("bullmq");
  const { sendEmail } = await import("@/lib/email/gmail-client");

  const worker = new Worker<OutgoingEmail>(
    "emails",
    async (job) => {
      await sendEmail(job.data);
    },
    {
      connection: {
        host: process.env.REDIS_HOST || "localhost",
        port: parseInt(process.env.REDIS_PORT || "6379"),
      },
    },
  );

  worker.on("failed", (job, error) => {
    console.error(
      `[EmailWorker] Falha ao enviar email (job ${job?.id}, destinatário ${job?.data?.to}):`,
      error,
    );
  });

  worker.on("error", (error) => {
    console.error("[EmailWorker] Erro no worker de emails:", error);
  });

  // E-mails de novidades (RF22) e lembretes de prazo (RF23), agendados.
  const {
    SCHEDULED_EMAILS_QUEUE,
    redisConnection,
    runScheduledEmailJob,
    scheduleEmailJobs,
  } = await import("@/lib/email/schedules");

  const scheduledWorker = new Worker(
    SCHEDULED_EMAILS_QUEUE,
    async (job) => {
      await runScheduledEmailJob(job.name);
    },
    { connection: redisConnection },
  );

  scheduledWorker.on("failed", (job, error) => {
    console.error(
      `[ScheduledEmails] Falha na tarefa ${job?.name} (job ${job?.id}):`,
      error,
    );
  });

  scheduledWorker.on("error", (error) => {
    console.error("[ScheduledEmails] Erro no worker agendado:", error);
  });

  try {
    await scheduleEmailJobs();
  } catch (error) {
    console.error("[ScheduledEmails] Falha ao registrar os agendamentos:", error);
  }
}
