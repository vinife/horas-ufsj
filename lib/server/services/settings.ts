import "server-only";

import { getConnectionTestQueue, type ConnectionTestResult } from "@/lib/email/connection-test-queue";
import { getStatusQueue } from "@/lib/server/data/settings";
import { DomainError, notFound } from "@/lib/server/errors";
import type { StatusQueue } from "@/lib/schemas/settings.schema";
import { prepareForSave, SecretWithoutKeyError } from "@/lib/settings/core";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "@/lib/settings/crypto";
import type { InboxModality } from "@/lib/settings/definitions/mail-inboxes";
import { SETTINGS, type SettingValues } from "@/lib/settings/registry";
import { getSetting } from "@/lib/settings/server";

const MAX_RETRY = 500;

/**
 * Enfileira o teste de conexão com a configuração do formulário (ainda não
 * salva). Segredos em branco = os salvos; os digitados vão criptografados.
 */
export async function startConnectionTest(
  test:
    | { kind: "smtp"; value: SettingValues["mail.smtp"] }
    | { kind: "inbox"; modality: InboxModality; value: SettingValues["mail.inboxes"] },
) {
  const key = test.kind === "smtp" ? "mail.smtp" : "mail.inboxes";
  const current = await getSetting(key, { fresh: true });
  const cipher = hasEncryptionKey()
    ? { encrypt: (plain: string) => encryptSecret(plain), decrypt: (stored: string) => decryptSecret(stored) }
    : null;

  let stored: unknown;
  try {
    // prepareForSave só monta o valor; nada é gravado aqui.
    stored = prepareForSave(SETTINGS[key] as never, test.value as never, current as never, { cipher }).stored;
  } catch (error) {
    if (error instanceof SecretWithoutKeyError) {
      throw new DomainError(
        "Para testar uma senha nova, configure a chave de criptografia (SETTINGS_ENCRYPTION_KEY).",
        400,
      );
    }
    throw error;
  }

  const job = await getConnectionTestQueue().add(
    test.kind,
    test.kind === "smtp" ? { kind: "smtp", stored } : { kind: "inbox", modality: test.modality, stored },
  );
  return { jobId: job.id as string };
}

export type ConnectionTestState =
  | { state: "pending" }
  | { state: "done"; result: ConnectionTestResult };

export async function getConnectionTestResult(jobId: string): Promise<ConnectionTestState> {
  const job = await getConnectionTestQueue().getJob(jobId);
  if (!job) throw notFound("Teste não encontrado. Tente novamente.");
  const state = await job.getState();
  if (state === "completed") return { state: "done", result: job.returnvalue as ConnectionTestResult };
  if (state === "failed") {
    return { state: "done", result: { ok: false, message: job.failedReason || "O teste falhou." } };
  }
  return { state: "pending" };
}

/** Reenvia os jobs que falharam de vez (até 500 por vez). */
export async function retryFailedJobs(queueName: StatusQueue) {
  const queue = getStatusQueue(queueName);
  const failed = await queue.getFailed(0, MAX_RETRY - 1);
  let retried = 0;
  for (const job of failed) {
    try {
      await job.retry("failed");
      retried += 1;
    } catch {
      // job removido no meio do caminho: ignora
    }
  }
  return { retried };
}
