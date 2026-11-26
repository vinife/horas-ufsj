import { Queue } from "bullmq";
import { redisConnection } from "@/lib/redis-connection";
import type { OutgoingMail } from "./types";
import { createLogger } from "@/lib/logger";

const log = createLogger("MailQueue");

export const SEND_MAIL_QUEUE = "send-mail";
export const SEND_MAIL_ATTEMPTS = 5;

/**
 * Fila de envio. O Next só produz; quem fala SMTP é o mail-worker
 * (workers/mail-worker.ts).
 */
export const sendMailQueue = new Queue<OutgoingMail>(SEND_MAIL_QUEUE, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: SEND_MAIL_ATTEMPTS,
    // 10s, 20s, 40s, 80s entre as tentativas
    backoff: { type: "exponential", delay: 10_000 },
    removeOnComplete: { count: 1000 },
    removeOnFail: { count: 5000 },
  },
});

/**
 * Enfileira um e-mail para envio assíncrono — nunca bloqueia nem falha a
 * request que disparou o evento. Falhas de envio ficam no log do mail-worker.
 */
export async function enqueueMail(mail: OutgoingMail) {
  try {
    await sendMailQueue.add("send-mail", mail);
  } catch (error) {
    log.error("Falha ao enfileirar e-mail", { error });
  }
}
