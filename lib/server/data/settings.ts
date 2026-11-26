import "server-only";

import { Queue } from "bullmq";
import { loadMailConfig } from "@/lib/email/load-config";
import { sendMailQueue } from "@/lib/email/queue";
import { readInboxRun, type InboxRunStatus } from "@/lib/email/status";
import { readHeartbeat } from "@/lib/monitoring/heartbeat";
import type { InboxStatus } from "@/lib/email/config";
import { redisConnection } from "@/lib/redis-connection";
import { STATUS_QUEUES, type StatusQueue } from "@/lib/schemas/settings.schema";

// ---------------------------------------------------------------------------
// Status do mail-worker
// ---------------------------------------------------------------------------

const queues = new Map<StatusQueue, Queue>();

/** Fila pelo nome (só leitura de contagens e reprocessamento de falhas). */
export function getStatusQueue(name: StatusQueue): Queue {
  if (name === "send-mail") return sendMailQueue;
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: redisConnection });
    queues.set(name, queue);
  }
  return queue;
}

export type QueueCounts = {
  name: StatusQueue;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  paused: number;
};

export type MailStatus = {
  worker: { online: boolean; lastSeenAt: string | null };
  send: { active: boolean; issues: string[] };
  inboxes: (InboxStatus & InboxRunStatus)[];
  queues: QueueCounts[];
};

export async function getMailStatus(): Promise<MailStatus> {
  const [heartbeat, config] = await Promise.all([readHeartbeat("mail-worker"), loadMailConfig({ fresh: true })]);

  const [inboxes, queueCounts] = await Promise.all([
    Promise.all(config.inbox.statuses.map(async (status) => ({ ...status, ...(await readInboxRun(status.id)) }))),
    Promise.all(
      STATUS_QUEUES.map(async (name): Promise<QueueCounts> => {
        try {
          const counts = await getStatusQueue(name).getJobCounts("waiting", "active", "delayed", "failed", "paused");
          return {
            name,
            waiting: counts.waiting ?? 0,
            active: counts.active ?? 0,
            delayed: counts.delayed ?? 0,
            failed: counts.failed ?? 0,
            paused: counts.paused ?? 0,
          };
        } catch {
          return { name, waiting: 0, active: 0, delayed: 0, failed: 0, paused: 0 };
        }
      }),
    ),
  ]);

  return {
    worker: { online: heartbeat !== null, lastSeenAt: heartbeat?.at ?? null },
    send: config.send.enabled ? { active: true, issues: [] } : { active: false, issues: config.send.issues },
    inboxes,
    queues: queueCounts,
  };
}
