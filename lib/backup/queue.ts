import { Queue } from "bullmq";
import { redisConnection } from "@/lib/redis-connection";

/**
 * Fila do serviço `backup` (workers/backup-worker.ts):
 *   - "backup"       → dump do Postgres (agendado por BACKUP_CRON ou manual);
 *   - "audit-purge"  → purga da auditoria por retenção (diária).
 */
export const BACKUP_QUEUE = "db-backup";
export const BACKUP_JOB = "backup";
export const AUDIT_PURGE_JOB = "audit-purge";

export type BackupJobData = { trigger: "scheduled" | "manual"; requestedBy?: { id: string; label: string } };

let queue: Queue<BackupJobData> | null = null;

export function getBackupQueue() {
  queue ??= new Queue<BackupJobData>(BACKUP_QUEUE, {
    connection: redisConnection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 100 },
    },
  });
  return queue;
}
