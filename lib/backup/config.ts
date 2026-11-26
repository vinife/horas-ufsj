import { DEFAULT_RETENTION, type RetentionPolicy } from "./retention";
import { parseBackupKey } from "./crypto-stream";

/**
 * Configuração do serviço `backup` (variáveis do compose; é infraestrutura,
 * não aparece em Configurações). Veja .env.example → "Backup".
 */
export type BackupConfig = {
  cron: string;
  timezone: string;
  dir: string;
  retention: RetentionPolicy;
  key: Buffer | null;
  driveFolderId: string | null;
};

function intEnv(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function loadBackupConfig(env: NodeJS.ProcessEnv = process.env): BackupConfig {
  return {
    cron: env.BACKUP_CRON?.trim() || "0 3 * * *",
    timezone: env.BACKUP_TZ?.trim() || "America/Sao_Paulo",
    dir: env.BACKUP_DIR?.trim() || "/backups",
    retention: {
      daily: intEnv(env.BACKUP_KEEP_DAILY, DEFAULT_RETENTION.daily),
      weekly: intEnv(env.BACKUP_KEEP_WEEKLY, DEFAULT_RETENTION.weekly),
      monthly: intEnv(env.BACKUP_KEEP_MONTHLY, DEFAULT_RETENTION.monthly),
    },
    key: parseBackupKey(env.BACKUP_ENCRYPTION_KEY),
    driveFolderId: env.BACKUP_DRIVE_FOLDER_ID?.trim() || null,
  };
}
