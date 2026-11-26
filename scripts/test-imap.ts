import "../workers/load-env";

import { loadMailConfig } from "../lib/email/load-config";
import { connectImap, disconnectImap } from "../lib/email/inbox/imap-client";

/**
 * Testa o IMAP em vigor (Configurações → E-mail ou, sem nada salvo, o .env):
 * conecta em cada caixa ativa e lista os assuntos dos 5 últimos e-mails. Não altera nada (não marca
 * como lido).
 *
 * Uso: bun run test:imap
 */
async function main() {
  const { inbox } = await loadMailConfig();
  for (const status of inbox.statuses.filter((s) => !s.active)) {
    console.log(`- ${status.label}: ${status.issues.join(" ")}`);
  }
  if (inbox.mailboxes.length === 0) {
    console.error("Nenhuma caixa ativa para testar.");
    process.exit(1);
  }

  let failures = 0;
  for (const mailbox of inbox.mailboxes) {
    const label = `${mailbox.id} (${mailbox.host}:${mailbox.port}, ${mailbox.user}, pasta ${mailbox.folder})`;
    try {
      const client = await connectImap(mailbox);
      try {
        const lock = await client.getMailboxLock(mailbox.folder, { readOnly: true });
        try {
          const exists = client.mailbox ? client.mailbox.exists : 0;
          console.log(`\n✔ ${label}: ${exists} e-mail(s)`);
          if (exists > 0) {
            const from = Math.max(1, exists - 4);
            const lines: string[] = [];
            for await (const message of client.fetch(`${from}:*`, { envelope: true })) {
              lines.push(
                `  - ${message.envelope?.date ? new Date(message.envelope.date).toISOString() : "?"}  ${message.envelope?.subject ?? "(sem assunto)"}`,
              );
            }
            console.log(lines.reverse().join("\n"));
          }
        } finally {
          lock.release();
        }
      } finally {
        await disconnectImap(client);
      }
    } catch (error) {
      failures += 1;
      console.error(`\n✘ ${label}:`, error instanceof Error ? error.message : error);
    }
  }
  process.exit(failures > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error("✘ Falha no teste de IMAP:", error instanceof Error ? error.message : error);
  process.exit(1);
});
