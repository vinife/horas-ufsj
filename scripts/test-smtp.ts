import "../workers/load-env";

import { loadMailConfig } from "../lib/email/load-config";
import { createMailTransport } from "../lib/email/transport";

/**
 * Testa o SMTP em vigor (Configurações → E-mail ou, sem nada salvo, o .env): verifica a conexão/autenticação e envia
 * um e-mail de teste (direto, sem passar pela fila).
 *
 * Uso: bun run test:smtp destino@exemplo.com
 */
async function main() {
  const to = process.argv[2];
  if (!to || !to.includes("@")) {
    console.error("Uso: bun run test:smtp <destino@exemplo.com>");
    process.exit(1);
  }

  const { send } = await loadMailConfig();
  if (!send.enabled) {
    console.error(`Envio desativado: ${send.issues.join(" ")}`);
    process.exit(1);
  }

  const { smtp } = send;
  console.log(
    `SMTP ${smtp.host}:${smtp.port} (secure=${smtp.secure}, auth=${smtp.auth.mode}), remetente ${send.from}`,
  );

  const transport = createMailTransport(smtp);
  try {
    await transport.verify();
    console.log("✔ Conexão e autenticação OK");

    const info = await transport.sendMail({
      from: send.from,
      to,
      subject: "Teste de envio — Horas UFSJ",
      text: `E-mail de teste enviado em ${new Date().toLocaleString("pt-BR")}.`,
      html: `<p>E-mail de teste enviado em <strong>${new Date().toLocaleString("pt-BR")}</strong>.</p>`,
    });
    console.log(`✔ Enviado (messageId ${info.messageId})`);
    if (info.rejected.length > 0) {
      console.warn("Destinatários recusados pelo servidor:", info.rejected);
    }
  } finally {
    transport.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("✘ Falha no teste de SMTP:", error instanceof Error ? error.message : error);
    process.exit(1);
  });
