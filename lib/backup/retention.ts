/**
 * Retenção dos backups (avô-pai-filho), puro e testável:
 *   - o backup mais recente de cada um dos últimos `daily` dias;
 *   - o mais recente de cada uma das últimas `weekly` semanas ISO;
 *   - o mais recente de cada um dos últimos `monthly` meses.
 * Datas em UTC (o nome do arquivo também é em UTC).
 */

export type RetentionPolicy = { daily: number; weekly: number; monthly: number };
export type BackupEntry = { name: string; createdAt: Date };

export const DEFAULT_RETENTION: RetentionPolicy = { daily: 7, weekly: 4, monthly: 6 };

const FILE_PATTERN = /^horas-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.dump(\.enc)?$/;

export function backupFileName(date: Date, encrypted: boolean) {
  const iso = date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return `horas-${iso}.dump${encrypted ? ".enc" : ""}`;
}

/** Data de um arquivo de backup pelo nome; null se não for um backup nosso. */
export function parseBackupFileName(name: string): Date | null {
  const match = FILE_PATTERN.exec(name);
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match;
  return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s));
}

function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function monthKey(date: Date) {
  return date.toISOString().slice(0, 7);
}

/** Semana ISO 8601 (segunda a domingo), ex.: "2026-W48". */
export function isoWeekKey(date: Date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - weekday); // quinta-feira da mesma semana
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function keepLatestPerBucket<T extends BackupEntry>(sorted: T[], bucket: (date: Date) => string, count: number, keep: Set<string>) {
  if (count <= 0) return;
  const seen = new Set<string>();
  for (const entry of sorted) {
    const key = bucket(entry.createdAt);
    if (seen.has(key)) continue;
    seen.add(key);
    keep.add(entry.name);
    if (seen.size >= count) break;
  }
}

/** Divide os backups em mantidos e a apagar. Nunca apaga o mais recente. */
export function applyRetention<T extends BackupEntry>(entries: T[], policy: RetentionPolicy = DEFAULT_RETENTION) {
  const sorted = [...entries].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const keep = new Set<string>();
  if (sorted[0]) keep.add(sorted[0].name);
  keepLatestPerBucket(sorted, dayKey, policy.daily, keep);
  keepLatestPerBucket(sorted, isoWeekKey, policy.weekly, keep);
  keepLatestPerBucket(sorted, monthKey, policy.monthly, keep);
  return {
    keep: sorted.filter((entry) => keep.has(entry.name)),
    remove: sorted.filter((entry) => !keep.has(entry.name)),
  };
}
