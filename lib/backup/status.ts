import { getRedis } from "@/lib/redis";

/**
 * Situação do último backup no Redis (hash `backup:status`), lida em
 * Configurações → Status. Falhas aqui nunca afetam o backup.
 */
export const BACKUP_STATUS_KEY = "backup:status";
/** Sem backup bem-sucedido há mais que isso = "Atrasado" na tela. */
export const BACKUP_STALE_HOURS = 26;

export type BackupDriveState = "ok" | "desativado" | "erro";

export type BackupStatus = {
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastFile: string | null;
  lastSize: number | null;
  lastDurationMs: number | null;
  lastError: string | null;
  lastErrorAt: string | null;
  drive: BackupDriveState | null;
  driveError: string | null;
  encrypted: boolean | null;
};

const EMPTY: BackupStatus = {
  lastRunAt: null,
  lastSuccessAt: null,
  lastFile: null,
  lastSize: null,
  lastDurationMs: null,
  lastError: null,
  lastErrorAt: null,
  drive: null,
  driveError: null,
  encrypted: null,
};

export async function recordBackupStatus(fields: Partial<Record<keyof BackupStatus, string | number | boolean | null>>) {
  try {
    const redis = await getRedis();
    const entries = Object.entries(fields).map(([key, value]) => [key, value === null ? "" : String(value)]);
    if (entries.length) await redis.hSet(BACKUP_STATUS_KEY, Object.fromEntries(entries));
  } catch {
    // ignora
  }
}

export async function readBackupStatus(): Promise<BackupStatus> {
  try {
    const redis = await getRedis();
    const raw = await redis.hGetAll(BACKUP_STATUS_KEY);
    const text = (key: keyof BackupStatus) => (raw[key] ? raw[key] : null);
    const num = (key: keyof BackupStatus) => (raw[key] ? Number(raw[key]) : null);
    return {
      lastRunAt: text("lastRunAt"),
      lastSuccessAt: text("lastSuccessAt"),
      lastFile: text("lastFile"),
      lastSize: num("lastSize"),
      lastDurationMs: num("lastDurationMs"),
      lastError: text("lastError"),
      lastErrorAt: text("lastErrorAt"),
      drive: (text("drive") as BackupDriveState | null) ?? null,
      driveError: text("driveError"),
      encrypted: raw.encrypted ? raw.encrypted === "true" : null,
    };
  } catch {
    return EMPTY;
  }
}

export function isBackupStale(status: Pick<BackupStatus, "lastSuccessAt">, now = Date.now()) {
  if (!status.lastSuccessAt) return true;
  return now - new Date(status.lastSuccessAt).getTime() > BACKUP_STALE_HOURS * 3_600_000;
}
