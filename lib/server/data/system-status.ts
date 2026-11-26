import "server-only";

import { isBackupStale, readBackupStatus, type BackupStatus } from "@/lib/backup/status";
import { db } from "@/lib/db";
import { readHeartbeat, type HeartbeatService } from "@/lib/monitoring/heartbeat";
import { getRedis } from "@/lib/redis";
import { runHealthChecks } from "@/lib/server/health";

/**
 * Situação dos serviços em Configurações → Status. Banco e Redis são
 * conferidos na hora (mesmos checks do /api/health); os processos sem HTTP
 * pelo heartbeat no Redis (expira em 30 s).
 */

export type ServiceId = "database" | "redis" | HeartbeatService;

export type ServiceStatus = {
  id: ServiceId;
  label: string;
  online: boolean;
  lastSeenAt: string | null;
};

export type SystemStatus = {
  services: ServiceStatus[];
  backup: BackupStatus & { stale: boolean };
};

const HEARTBEAT_LABELS: Record<HeartbeatService, string> = {
  "worker-ia": "Worker de IA",
  "mail-worker": "Mail-worker",
  backup: "Backup",
};

export async function getSystemStatus(): Promise<SystemStatus> {
  const now = new Date().toISOString();
  const [health, heartbeats, backup] = await Promise.all([
    runHealthChecks({
      database: () => db.$queryRaw`SELECT 1`,
      redis: async () => (await getRedis()).ping(),
    }),
    Promise.all(
      (Object.keys(HEARTBEAT_LABELS) as HeartbeatService[]).map(async (id) => ({ id, beat: await readHeartbeat(id) })),
    ),
    readBackupStatus(),
  ]);

  return {
    services: [
      { id: "database", label: "Banco de dados", online: health.checks.database === "ok", lastSeenAt: health.checks.database === "ok" ? now : null },
      { id: "redis", label: "Redis (filas)", online: health.checks.redis === "ok", lastSeenAt: health.checks.redis === "ok" ? now : null },
      ...heartbeats.map(({ id, beat }) => ({
        id,
        label: HEARTBEAT_LABELS[id],
        online: beat !== null,
        lastSeenAt: beat?.at ?? null,
      })),
    ],
    backup: { ...backup, stale: isBackupStale(backup) },
  };
}
