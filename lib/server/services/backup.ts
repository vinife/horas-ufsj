import "server-only";

import { BACKUP_JOB, getBackupQueue } from "@/lib/backup/queue";
import { conflict } from "@/lib/server/errors";

/** "Fazer backup agora": enfileira um backup manual (um de cada vez). */
export async function requestManualBackup(admin: { id: string; label: string }) {
  const queue = getBackupQueue();
  const running = await queue.getJobs(["active", "waiting"], 0, 20);
  if (running.some((job) => job.name === BACKUP_JOB)) {
    throw conflict("Já há um backup em andamento. Aguarde ele terminar.");
  }
  const job = await queue.add(BACKUP_JOB, { trigger: "manual", requestedBy: admin });
  return { jobId: job.id ?? "" };
}
