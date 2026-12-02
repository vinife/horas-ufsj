import "./load-env";

import { Queue, Worker, type Job } from "bullmq";
import { db } from "@/lib/db";
import type { MailConfig } from "@/lib/email/config";
import { runConnectionTest } from "@/lib/email/connection-test";
import {
  getConnectionTestQueue,
  SETTINGS_TEST_QUEUE,
  type ConnectionTestJob,
} from "@/lib/email/connection-test-queue";
import { closeAllImapClients } from "@/lib/email/inbox/imap-client";
import { pollMailbox, reprocessReviewedEmail } from "@/lib/email/inbox/poll-mailbox";
import { loadMailConfig } from "@/lib/email/load-config";
import { createLogger } from "@/lib/email/logger";
import { MAIL_INBOX_QUEUE } from "@/lib/email/queue-names";
import { SEND_MAIL_QUEUE, sendMailQueue } from "@/lib/email/queue";
import {
  runScheduledEmailJob,
  scheduleEmailJobs,
  SCHEDULED_EMAILS_QUEUE,
} from "@/lib/email/schedules";
import { applySendConfig, closeMailTransport, sendMail } from "@/lib/email/send-mail";
import { auditStandalone } from "@/lib/audit/audit";
import { setProcessActor } from "@/lib/audit/context";
import { maskEmail } from "@/lib/audit/redact";
import { HEARTBEAT_INTERVAL_MS, writeHeartbeat } from "@/lib/monitoring/heartbeat";
import type { OutgoingMail } from "@/lib/email/types";
import { certificadoQueue } from "@/lib/queue";
import { redis } from "@/lib/redis";
import { redisConnection } from "@/lib/redis-connection";
import type { SettingKey } from "@/lib/settings/registry";
import {
  getSettingVersions,
  importSettingsFromEnv,
  SETTINGS_CHANGED_CHANNEL,
} from "@/lib/settings/server";

/**
 * mail-worker: processo único responsável por todo o tráfego de e-mail.
 *   send-mail          → envia por SMTP (Nodemailer)
 *   scheduled-emails   → resumo dos admins e lembretes de estágio (cron)
 *   mail-inbox         → lê as caixas IMAP e importa certificados para a IA
 *   settings-test-mail → "Testar conexão" da tela de Configurações
 * Sem API HTTP: fala só com o Redis, o Postgres, o Drive e o servidor de e-mail.
 *
 * A configuração vem de Configurações → E-mail (com fallback para o .env) e é
 * reaplicada sem reiniciar quando muda (aviso por Redis pub/sub + conferência
 * periódica das versões). Faltando credenciais, a parte afetada fica
 * desativada e o resto continua — o processo nunca cai por configuração.
 */

const INBOX_SCHEDULER_PREFIX = "inbox:";
const MAIL_SETTING_KEYS: SettingKey[] = ["mail.smtp", "mail.inboxes"];
const VERSION_CHECK_MS = 60_000;

const log = createLogger("MailWorker");

type InboxJob = { mailboxId: string; reviewEmailId?: string };

class MailRuntime {
  private config: MailConfig | undefined;
  private versions: Record<string, number> = {};
  private applying: Promise<void> = Promise.resolve();

  readonly inboxQueue = new Queue<InboxJob>(MAIL_INBOX_QUEUE, { connection: redisConnection });
  readonly workers: Worker[] = [];
  private sendWorker!: Worker<OutgoingMail>;

  start() {
    this.sendWorker = this.startSendWorker();
    this.workers.push(
      this.sendWorker,
      this.startScheduledWorker(),
      this.startInboxWorker(),
      this.startTestWorker(),
    );
    for (const worker of this.workers) {
      worker.on("error", (error) => log.error("Erro no worker", { queue: worker.name, error }));
    }
  }

  /** Recarrega a configuração do banco e aplica (chamadas são serializadas). */
  refresh(reason: string) {
    this.applying = this.applying.then(async () => {
      try {
        const [config, versions] = await Promise.all([
          loadMailConfig({ fresh: true }),
          getSettingVersions(MAIL_SETTING_KEYS),
        ]);
        await this.apply(config);
        this.versions = versions;
        log.info("Configuração aplicada", { motivo: reason, versoes: versions });
      } catch (error) {
        log.error("Falha ao aplicar a configuração", { motivo: reason, error });
      }
    });
    return this.applying;
  }

  async checkVersions() {
    try {
      const versions = await getSettingVersions(MAIL_SETTING_KEYS);
      if (MAIL_SETTING_KEYS.some((key) => versions[key] !== this.versions[key])) {
        await this.refresh("versão mudou");
      }
    } catch (error) {
      log.warn("Não foi possível conferir as versões da configuração", { error });
    }
  }

  heartbeat() {
    const config = this.config;
    return writeHeartbeat("mail-worker", {
      pid: process.pid,
      envio: config?.send.enabled ?? false,
      caixas: config?.inbox.mailboxes.map((box) => box.id) ?? [],
    });
  }

  private async apply(config: MailConfig) {
    this.config = config;

    // Envio: sem configuração completa, o worker pausa e os e-mails esperam na fila.
    applySendConfig(config.send);
    if (config.send.enabled) {
      // resume() também inicia o worker se ele ainda não estiver rodando.
      if (!this.sendWorker.isRunning() || this.sendWorker.isPaused()) this.sendWorker.resume();
      log.info("Envio ativo", {
        host: config.send.smtp.host,
        port: config.send.smtp.port,
        secure: config.send.smtp.secure,
        auth: config.send.smtp.auth.mode,
      });
    } else {
      if (!this.sendWorker.isPaused()) await this.sendWorker.pause(true);
      log.warn("Envio desativado: os e-mails ficam na fila até a configuração ser concluída", {
        pendencias: config.send.issues,
      });
    }

    // Leitura: um agendamento por caixa ativa; remove os das demais.
    const active = new Map(config.inbox.mailboxes.map((box) => [`${INBOX_SCHEDULER_PREFIX}${box.id}`, box]));
    for (const scheduler of await this.inboxQueue.getJobSchedulers()) {
      if (scheduler.key.startsWith(INBOX_SCHEDULER_PREFIX) && !active.has(scheduler.key)) {
        await this.inboxQueue.removeJobScheduler(scheduler.key);
      }
    }
    for (const [key, mailbox] of active) {
      await this.inboxQueue.upsertJobScheduler(
        key,
        { every: mailbox.pollIntervalMs, immediately: true },
        {
          name: "poll",
          data: { mailboxId: mailbox.id },
          opts: { removeOnComplete: { count: 100 }, removeOnFail: { count: 500 } },
        },
      );
    }
    for (const status of config.inbox.statuses) {
      if (status.active) {
        log.info("Leitura de caixa ativa", { caixa: status.id });
      } else if (status.issues.some((issue) => issue !== "Caixa desativada.")) {
        log.warn("Caixa de entrada desativada por configuração incompleta", {
          caixa: status.id,
          pendencias: status.issues,
        });
      }
    }
  }

  private startSendWorker() {
    const worker = new Worker<OutgoingMail>(
      SEND_MAIL_QUEUE,
      async (job) => {
        const info = await sendMail(job.data);
        return { messageId: info.messageId };
      },
      // Só começa depois da primeira configuração aplicada.
      { connection: redisConnection, concurrency: 2, autorun: false },
    );
    worker.on("failed", (job, error) => {
      if (!job) return;
      const attempts = job.opts.attempts ?? 1;
      const fields = {
        jobId: job.id,
        to: maskEmail(job.data.to),
        subject: job.data.subject,
        attempt: job.attemptsMade,
        attempts,
        error,
      };
      if (job.attemptsMade >= attempts) {
        log.error("Falha definitiva no envio de e-mail", fields);
        void auditStandalone({
          action: "mail.send.failed",
          entityType: "MailJob",
          entityId: job.id ?? null,
          outcome: "error",
          metadata: {
            to: maskEmail(job.data.to),
            subject: job.data.subject,
            attempts: job.attemptsMade,
            error: error.message.slice(0, 300),
          },
        });
      } else {
        log.warn("Falha no envio; nova tentativa agendada", fields);
      }
    });
    return worker;
  }

  private startScheduledWorker() {
    const worker = new Worker(
      SCHEDULED_EMAILS_QUEUE,
      async (job) => runScheduledEmailJob(job.name),
      { connection: redisConnection },
    );
    worker.on("failed", (job, error) => {
      log.error("Falha na tarefa agendada", { task: job?.name, jobId: job?.id, error });
    });
    return worker;
  }

  private startInboxWorker() {
    const worker = new Worker<InboxJob>(
      MAIL_INBOX_QUEUE,
      async (job: Job<InboxJob>) => {
        const mailbox = this.config?.inbox.mailboxes.find((box) => box.id === job.data.mailboxId);
        if (!mailbox) return { skipped: "caixa desativada ou fora da configuração" };
        if (job.data.reviewEmailId) return reprocessReviewedEmail(mailbox, job.data.reviewEmailId);
        return pollMailbox(mailbox);
      },
      // Uma leitura por vez neste processo; o lock no Redis cobre réplicas.
      { connection: redisConnection, concurrency: 1, autorun: false },
    );
    worker.on("failed", (job, error) => {
      log.error("Falha ao ler a caixa", { mailbox: job?.data.mailboxId, error });
    });
    return worker;
  }

  private startTestWorker() {
    return new Worker<ConnectionTestJob>(
      SETTINGS_TEST_QUEUE,
      async (job) => {
        const result = await runConnectionTest(job.data);
        log.info("Teste de conexão", { tipo: job.data.kind, ok: result.ok });
        return result;
      },
      { connection: redisConnection, concurrency: 2 },
    );
  }

  runPending() {
    // run() só resolve quando o worker fecha: não aguardar.
    // O de envio é ligado/pausado por apply().
    for (const worker of this.workers) {
      if (worker !== this.sendWorker && !worker.isRunning()) void worker.run();
    }
  }
}

async function subscribeToChanges(runtime: MailRuntime) {
  const subscriber = redis.duplicate();
  subscriber.on("error", (error) => log.warn("Erro na assinatura do Redis", { error }));
  await subscriber.connect();
  await subscriber.subscribe(SETTINGS_CHANGED_CHANNEL, (message) => {
    try {
      const { key } = JSON.parse(message) as { key?: string };
      if (key && (MAIL_SETTING_KEYS as string[]).includes(key)) {
        void runtime.refresh(`${key} alterada`);
      }
    } catch {
      // mensagem inválida: ignora
    }
  });
  return subscriber;
}

async function main() {
  setProcessActor({ type: "worker", label: "mail-worker" });
  await importSettingsFromEnv().catch((error) =>
    log.error("Falha ao importar as configurações do .env", { error }),
  );

  const runtime = new MailRuntime();
  runtime.start();
  await runtime.refresh("início");
  runtime.runPending();

  try {
    await scheduleEmailJobs();
  } catch (error) {
    log.error("Falha ao registrar os agendamentos", { error });
  }

  let subscriber: Awaited<ReturnType<typeof subscribeToChanges>> | undefined;
  try {
    subscriber = await subscribeToChanges(runtime);
  } catch (error) {
    log.warn("Sem assinatura de mudanças no Redis; só a conferência periódica vale", { error });
  }

  await runtime.heartbeat();
  const timers = [
    setInterval(() => void runtime.heartbeat(), HEARTBEAT_INTERVAL_MS),
    setInterval(() => void runtime.checkVersions(), VERSION_CHECK_MS),
  ];

  const queues: Queue[] = [sendMailQueue, certificadoQueue, runtime.inboxQueue, getConnectionTestQueue()];

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("Encerrando…", { signal });
    timers.forEach(clearInterval);
    await subscriber?.quit().catch(() => undefined);
    // close() espera os jobs em andamento terminarem.
    await Promise.allSettled(runtime.workers.map((worker) => worker.close()));
    await closeAllImapClients();
    closeMailTransport();
    await Promise.allSettled(queues.map((queue) => queue.close()));
    await Promise.allSettled([
      redis.isOpen ? redis.quit() : Promise.resolve(),
      db.$disconnect(),
    ]);
    log.info("Encerrado");
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  log.info("mail-worker iniciado");
}

main().catch((error) => {
  log.error("Falha ao iniciar o mail-worker", { error });
  process.exit(1);
});
