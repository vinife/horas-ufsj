import { Queue } from "bullmq";
import { redisConnection } from "@/lib/redis-connection";
import type { InboxModality } from "@/lib/settings/definitions/mail-inboxes";

/**
 * "Testar conexão" de Configurações → E-mail. O Next enfileira a configuração
 * DO FORMULÁRIO (ainda não salva, segredos já criptografados) na fila
 * `settings-test-mail`; o mail-worker testa e devolve `{ ok, message }`.
 * Quem testa é o worker porque é ele que precisa alcançar o servidor.
 */

export const SETTINGS_TEST_QUEUE = "settings-test-mail";
export const CONNECTION_TEST_TIMEOUT_MS = 15_000;

export type ConnectionTestJob =
  | { kind: "smtp"; stored: unknown }
  | { kind: "inbox"; modality: InboxModality; stored: unknown };

export type ConnectionTestResult = { ok: boolean; message: string };

let queue: Queue<ConnectionTestJob> | undefined;

export function getConnectionTestQueue() {
  queue ??= new Queue<ConnectionTestJob>(SETTINGS_TEST_QUEUE, {
    connection: redisConnection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { age: 300 },
      removeOnFail: { age: 300 },
    },
  });
  return queue;
}
