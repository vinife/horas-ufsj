import { ImapFlow } from "imapflow";
import type { MailboxConfig } from "../config";

type ImapConnection = Pick<MailboxConfig, "host" | "port" | "secure" | "user" | "pass">;

const activeClients = new Set<ImapFlow>();

/** Abre uma conexão IMAP para a caixa (credenciais só das configurações). */
export async function connectImap(mailbox: ImapConnection) {
  const client = new ImapFlow({
    host: mailbox.host,
    port: mailbox.port,
    secure: mailbox.secure,
    auth: { user: mailbox.user, pass: mailbox.pass },
    // O log do imapflow (pino) é muito verboso e pode ecoar comandos.
    logger: false,
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
  });
  // Erros de socket depois de conectado não podem derrubar o processo.
  client.on("error", () => undefined);
  await client.connect();
  activeClients.add(client);
  client.on("close", () => activeClients.delete(client));
  return client;
}

export async function disconnectImap(client: ImapFlow) {
  activeClients.delete(client);
  try {
    await client.logout();
  } catch {
    client.close();
  }
}

/** Usado no desligamento do worker. */
export async function closeAllImapClients() {
  await Promise.all([...activeClients].map((client) => disconnectImap(client)));
}
