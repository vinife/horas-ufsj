import { randomUUID } from "node:crypto";
import { audit } from "@/lib/audit/audit";
import { db } from "@/lib/db";
import { enqueueCertificate } from "@/lib/queue";
import { getRedis } from "@/lib/redis";
import { DomainError } from "@/lib/server/errors";
import { createComplementarCertificate } from "@/lib/server/services/uploads";
import type { MailboxConfig } from "../config";
import { createLogger } from "../logger";
import { recordInboxRun } from "../status";
import { connectImap, disconnectImap } from "./imap-client";
import {
  processMessage,
  type InboxDeps,
  type InboundRecord,
  type ProcessOutcome,
} from "./process-message";

const log = createLogger("MailInbox");

/** Limite por execução para não segurar a caixa por muito tempo. */
const MAX_MESSAGES_PER_RUN = 50;
const LOCK_TTL_MS = 10 * 60 * 1000;

const recordSelect = {
  id: true,
  status: true,
  attempts: true,
  certificateIds: true,
} as const;

/** Implementação real das dependências (Prisma, Drive, BullMQ). */
function createDeps(markSeen: (uid: number) => Promise<void>): InboxDeps {
  return {
    log,
    markSeen,
    store: {
      find: (mailboxId, messageId) =>
        db.inboundEmail.findUnique({
          where: { mailboxId_messageId: { mailboxId, messageId } },
          select: recordSelect,
        }) as Promise<InboundRecord | null>,
      create: ({ record, ...data }) =>
        db.inboundEmail.create({
          data: { ...data, ...record },
          select: recordSelect,
        }) as Promise<InboundRecord>,
      update: async (id, data) => {
        // Estados finais (ENQUEUED/REJECTED/FAILED) entram na auditoria, na
        // mesma transação: só ids, remetente e assunto — nunca o corpo.
        if (!data.status || data.status === "PROCESSING") {
          await db.inboundEmail.update({ where: { id }, data });
          return;
        }
        await db.$transaction(async (tx) => {
          const updated = await tx.inboundEmail.update({
            where: { id },
            data,
            select: { id: true, mailboxId: true, fromAddress: true, subject: true, status: true, certificateIds: true, attempts: true },
          });
          await audit(tx, {
            action: "mail.inbound.processed",
            entityType: "InboundEmail",
            entityId: updated.id,
            outcome: updated.status === "FAILED" ? "error" : "success",
            metadata: {
              mailbox: updated.mailboxId,
              from: updated.fromAddress,
              subject: updated.subject,
              status: updated.status,
              certificateIds: updated.certificateIds,
              attempts: updated.attempts,
            },
          });
        });
      },
    },
    findStudentByEmail: (email) =>
      db.user.findFirst({
        where: {
          email: { equals: email, mode: "insensitive" },
          role: "STUDENT",
          accessStatus: "APPROVED",
        },
        select: { id: true, name: true, email: true },
      }),
    createCertificate: async (input) => {
      try {
        const created = await createComplementarCertificate({
          ...input,
          source: "EMAIL",
        });
        return { ok: true, id: created.id };
      } catch (error) {
        // Regra de negócio (ex.: limite atingido) = recusa, não erro temporário
        if (error instanceof DomainError && error.status < 500) {
          return { ok: false, reason: error.message };
        }
        throw error;
      }
    },
    enqueueCertificate,
  };
}

/** Garante uma única leitura por caixa por vez, mesmo com várias réplicas. */
async function withMailboxLock<T>(mailboxId: string, run: () => Promise<T>) {
  const redis = await getRedis();
  const key = `mail:inbox-lock:${mailboxId}`;
  const token = randomUUID();
  const acquired = await redis.set(key, token, { NX: true, PX: LOCK_TTL_MS });
  if (!acquired) return null;
  try {
    return await run();
  } finally {
    // Só libera se o lock ainda for nosso.
    await redis
      .eval(
        'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
        { keys: [key], arguments: [token] },
      )
      .catch(() => undefined);
  }
}

export type PollSummary = Record<ProcessOutcome, number> & { total: number };

export async function pollMailbox(mailbox: MailboxConfig): Promise<PollSummary | null> {
  try {
    const result = await pollMailboxOnce(mailbox);
    if (result) await recordInboxRun(mailbox.id, { summary: result });
    return result;
  } catch (error) {
    await recordInboxRun(mailbox.id, { error });
    throw error;
  }
}

async function pollMailboxOnce(mailbox: MailboxConfig): Promise<PollSummary | null> {
  const result = await withMailboxLock(mailbox.id, async () => {
    const summary: PollSummary = {
      total: 0,
      skipped: 0,
      enqueued: 0,
      rejected: 0,
      failed: 0,
      "gave-up": 0,
    };
    const client = await connectImap(mailbox);
    try {
      const lock = await client.getMailboxLock(mailbox.folder);
      try {
        const uidValidity = client.mailbox ? client.mailbox.uidValidity : BigInt(0);
        const uids = (await client.search({ seen: false }, { uid: true })) || [];
        const deps = createDeps(async (uid) => {
          await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
        });

        for (const uid of uids.slice(0, MAX_MESSAGES_PER_RUN)) {
          summary.total += 1;
          // Erro em um e-mail nunca interrompe os demais.
          try {
            const head = await client.fetchOne(
              String(uid),
              { envelope: true },
              { uid: true },
            );
            const outcome = await processMessage(
              mailbox,
              {
                uid,
                uidValidity,
                messageId: head ? head.envelope?.messageId : null,
                loadSource: async () => {
                  // `source` usa BODY.PEEK: baixar não marca como lido.
                  const full = await client.fetchOne(
                    String(uid),
                    { source: true },
                    { uid: true },
                  );
                  if (!full || !full.source) {
                    throw new Error("Não foi possível baixar o e-mail.");
                  }
                  return full.source;
                },
              },
              deps,
            );
            summary[outcome] += 1;
          } catch (error) {
            summary.failed += 1;
            log.error("Erro inesperado no e-mail", {
              mailbox: mailbox.id,
              uid,
              error,
            });
          }
        }
      } finally {
        lock.release();
      }
    } finally {
      await disconnectImap(client);
    }
    return summary;
  });

  if (result === null) {
    log.info("Leitura já em andamento; execução ignorada", { mailbox: mailbox.id });
  } else if (result.total > 0) {
    log.info("Leitura concluída", { mailbox: mailbox.id, ...result });
  }
  return result;
}
