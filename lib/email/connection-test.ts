import { resolveSetting, type SecretCipher } from "@/lib/settings/core";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "@/lib/settings/crypto";
import type { InboxModality } from "@/lib/settings/definitions/mail-inboxes";
import { SETTINGS } from "@/lib/settings/registry";
import { resolveSendConfig } from "./config";
import { connectImap, disconnectImap } from "./inbox/imap-client";
import { createMailTransport } from "./transport";

import {
  CONNECTION_TEST_TIMEOUT_MS,
  type ConnectionTestJob,
  type ConnectionTestResult,
} from "./connection-test-queue";

/** Execução do "Testar conexão" pelo mail-worker (veja connection-test-queue.ts). */

function cipher(): SecretCipher | null {
  return hasEncryptionKey()
    ? { encrypt: (plain) => encryptSecret(plain), decrypt: (stored) => decryptSecret(stored) }
    : null;
}

function withTimeout<T>(promise: Promise<T>, ms: number) {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Sem resposta do servidor em ${ms / 1000} segundos.`)), ms),
    ),
  ]);
}

/** Tira das mensagens de erro qualquer segredo que o servidor tenha ecoado. */
function scrub(message: string, secrets: string[]) {
  return secrets
    .filter((secret) => secret.length >= 4)
    .reduce((text, secret) => text.split(secret).join("••••••"), message)
    .slice(0, 500);
}

const warn = () => undefined;

async function testSmtp(stored: unknown): Promise<ConnectionTestResult> {
  const setting = resolveSetting(SETTINGS["mail.smtp"], stored, process.env, cipher(), warn);
  const config = resolveSendConfig({ ...setting, enabled: true });
  if (!config.enabled) return { ok: false, message: config.issues.join(" ") };

  const secrets = [setting.pass, setting.oauthClientSecret, setting.oauthRefreshToken];
  const transport = createMailTransport(config.smtp);
  try {
    await withTimeout(transport.verify(), CONNECTION_TEST_TIMEOUT_MS);
    return {
      ok: true,
      message:
        config.smtp.auth.mode === "none"
          ? `Conectado a ${config.smtp.host}:${config.smtp.port}.`
          : `Conectado a ${config.smtp.host}:${config.smtp.port} e autenticado.`,
    };
  } catch (error) {
    return { ok: false, message: scrub(error instanceof Error ? error.message : String(error), secrets) };
  } finally {
    transport.close();
  }
}

async function testInbox(modality: InboxModality, stored: unknown): Promise<ConnectionTestResult> {
  const setting = resolveSetting(SETTINGS["mail.inboxes"], stored, process.env, cipher(), warn);
  const box = setting.boxes[modality];
  const missing = [
    !box.host && "Informe o servidor IMAP.",
    !box.user && "Informe o usuário da caixa.",
    !box.pass && "Informe a senha da caixa.",
  ].filter(Boolean);
  if (missing.length > 0) return { ok: false, message: missing.join(" ") };

  let client: Awaited<ReturnType<typeof connectImap>> | undefined;
  try {
    const result = await withTimeout(
      (async () => {
        client = await connectImap(box);
        const mailbox = await client.mailboxOpen(box.folder, { readOnly: true });
        return mailbox.exists;
      })(),
      CONNECTION_TEST_TIMEOUT_MS,
    );
    return {
      ok: true,
      message: `Conectado a ${box.host}. A pasta ${box.folder} tem ${result} ${result === 1 ? "e-mail" : "e-mails"}.`,
    };
  } catch (error) {
    return { ok: false, message: scrub(error instanceof Error ? error.message : String(error), [box.pass]) };
  } finally {
    if (client) await disconnectImap(client).catch(() => undefined);
  }
}

/** Executado pelo mail-worker. */
export function runConnectionTest(job: ConnectionTestJob): Promise<ConnectionTestResult> {
  return job.kind === "smtp" ? testSmtp(job.stored) : testInbox(job.modality, job.stored);
}
