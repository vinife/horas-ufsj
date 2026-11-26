/**
 * Serviço `backup`: dump diário do Postgres (BACKUP_CRON), cópia criptografada
 * no Shared Drive e retenção — mais a purga da auditoria por retenção.
 * Também aceita backups manuais ("Fazer backup agora" em Configurações →
 * Status). Concorrência 1: nunca há dois backups ao mesmo tempo.
 *
 *   bun --conditions=react-server workers/backup-worker.ts
 *
 * Precisa de pg_dump/pg_restore da MESMA versão do servidor (16) — a imagem
 * `backup` do Dockerfile já traz.
 */
import { Worker, type Job } from "bullmq";
import { loadBackupConfig } from "@/lib/backup/config";
import { AUDIT_PURGE_JOB, BACKUP_JOB, BACKUP_QUEUE, getBackupQueue, type BackupJobData } from "@/lib/backup/queue";
import { runBackup, scrubSecrets } from "@/lib/backup/run-backup";
import { recordBackupStatus } from "@/lib/backup/status";
import { auditStandalone } from "@/lib/audit/audit";
import { setProcessActor, type AuditActor } from "@/lib/audit/context";
import { db } from "@/lib/db";
import { createLogger } from "@/lib/email/logger";
import { startHeartbeat } from "@/lib/monitoring/heartbeat";
import { redis } from "@/lib/redis";
import { redisConnection } from "@/lib/redis-connection";
import { getSetting } from "@/lib/settings/server";

const log = createLogger("Backup");

const BACKUP_ACTOR: AuditActor = { type: "worker", label: "backup" };

function actorOf(job: Job<BackupJobData>): AuditActor {
  const by = job.data.requestedBy;
  return by ? { type: "user", id: by.id, label: by.label } : BACKUP_ACTOR;
}

async function processBackup(job: Job<BackupJobData>) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL não definida.");
  const config = loadBackupConfig();
  const startedAt = new Date();
  await recordBackupStatus({ lastRunAt: startedAt.toISOString() });
  log.info("Backup iniciado", { jobId: job.id, gatilho: job.data.trigger });

  try {
    const result = await runBackup(databaseUrl, config, startedAt);
    await recordBackupStatus({
      lastSuccessAt: new Date().toISOString(),
      lastFile: result.file,
      lastSize: result.size,
      lastDurationMs: result.durationMs,
      encrypted: result.encrypted,
      drive: result.drive,
      driveError: result.driveError,
    });
    const fields = {
      jobId: job.id,
      arquivo: result.file,
      bytes: result.size,
      sha256: result.sha256,
      criptografado: result.encrypted,
      drive: result.drive,
      apagadosLocal: result.removedLocal.length,
      apagadosDrive: result.removedDrive.length,
      ms: result.durationMs,
    };
    await auditStandalone({
      action: "backup.run",
      entityType: "Backup",
      entityId: result.file,
      actor: actorOf(job),
      outcome: result.drive === "erro" ? "error" : "success",
      metadata: {
        jobId: job.id,
        trigger: job.data.trigger,
        bytes: result.size,
        sha256: result.sha256,
        encrypted: result.encrypted,
        drive: result.drive,
        driveError: result.driveError,
        removedLocal: result.removedLocal.length,
        removedDrive: result.removedDrive.length,
      },
    });
    if (!result.encrypted) log.warn("Backup gravado SEM criptografia (defina BACKUP_ENCRYPTION_KEY)", fields);
    if (result.drive === "erro") log.error("Backup local ok, mas a cópia no Drive falhou", { ...fields, erro: result.driveError });
    else log.info("Backup concluído", fields);
    return result;
  } catch (error) {
    const message = scrubSecrets(error instanceof Error ? error.message : String(error));
    await recordBackupStatus({ lastError: message, lastErrorAt: new Date().toISOString() });
    log.error("Backup falhou", { jobId: job.id, erro: message });
    await auditStandalone({
      action: "backup.run",
      entityType: "Backup",
      actor: actorOf(job),
      outcome: "error",
      metadata: { jobId: job.id, trigger: job.data.trigger, error: message },
    });
    throw new Error(message);
  }
}

/**
 * Purga da auditoria por retenção (Configurações → Auditoria). A função do
 * banco registra "audit.purge" com a âncora antes de apagar. Também loga o
 * último hash da cadeia (âncora externa: quem guarda os logs pode conferir).
 */
async function processAuditPurge(job: Job) {
  const { retentionDays } = await getSetting("audit");
  if (retentionDays > 0) {
    const before = new Date(Date.now() - retentionDays * 86_400_000);
    const rows = await db.$queryRaw<{ deleted: bigint }[]>`SELECT audit_purge(${before}::timestamptz) AS deleted`;
    const deleted = Number(rows[0]?.deleted ?? 0);
    log.info("Purga da auditoria", { jobId: job.id, retencaoDias: retentionDays, antesDe: before.toISOString(), apagados: deleted });
  } else {
    log.info("Purga da auditoria desativada (retenção 0)", { jobId: job.id });
  }
  const head = await db.auditLog.findFirst({ orderBy: { seq: "desc" }, select: { seq: true, hash: true } });
  if (head) log.info("Âncora da auditoria", { seq: head.seq.toString(), hash: head.hash });
  return { retentionDays };
}

async function main() {
  setProcessActor(BACKUP_ACTOR);
  const config = loadBackupConfig();
  const queue = getBackupQueue();

  await queue.upsertJobScheduler(
    "backup-diario",
    { pattern: config.cron, tz: config.timezone },
    { name: BACKUP_JOB, data: { trigger: "scheduled" }, opts: { removeOnComplete: 100, removeOnFail: 100 } },
  );

  await queue.upsertJobScheduler(
    "audit-purge-diario",
    { pattern: process.env.AUDIT_PURGE_CRON?.trim() || "30 4 * * *", tz: config.timezone },
    { name: AUDIT_PURGE_JOB, data: { trigger: "scheduled" }, opts: { removeOnComplete: 100, removeOnFail: 100 } },
  );

  const worker = new Worker<BackupJobData>(
    BACKUP_QUEUE,
    async (job) => {
      if (job.name === BACKUP_JOB) return processBackup(job);
      if (job.name === AUDIT_PURGE_JOB) return processAuditPurge(job);
      throw new Error(`Job desconhecido: ${job.name}`);
    },
    // Um dump grande pode passar do lock padrão (30 s): renovado a cada 1 min.
    { connection: redisConnection, concurrency: 1, lockDuration: 120_000 },
  );
  worker.on("error", (error) => log.error("Erro no worker", { error }));

  const stopHeartbeat = startHeartbeat("backup", () => ({ pid: process.pid, cron: config.cron }));

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("Encerrando…", { signal });
    stopHeartbeat();
    await worker.close();
    await queue.close();
    await Promise.allSettled([redis.isOpen ? redis.quit() : Promise.resolve(), db.$disconnect()]);
    log.info("Encerrado");
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  log.info("backup iniciado", {
    cron: config.cron,
    fuso: config.timezone,
    pasta: config.dir,
    criptografia: config.key !== null,
    drive: config.driveFolderId ? "ativado" : "desativado",
    retencao: config.retention,
  });
  if (!config.key) log.warn("Sem BACKUP_ENCRYPTION_KEY: backups locais sem criptografia e sem cópia no Drive");
}

main().catch((error) => {
  log.error("Falha ao iniciar o backup", { error });
  process.exit(1);
});
