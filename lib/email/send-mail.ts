import type { Transporter } from "nodemailer";
import type { SendConfig } from "./config";
import { createMailTransport } from "./transport";
import type { OutgoingMail } from "./types";

/**
 * Envio por SMTP. Só o mail-worker chama `sendMail`; o Next enfileira com
 * `enqueueMail` (lib/email/queue.ts). A configuração é trocada em tempo de
 * execução por `applySendConfig` quando o admin salva novas configurações.
 */

let current: SendConfig = { enabled: false, issues: ["Configuração ainda não carregada."] };
let transporter: Transporter | undefined;

export class MailSendDisabledError extends Error {
  constructor(issues: string[]) {
    super(`Envio de e-mail desativado: ${issues.join(" ")}`);
    this.name = "MailSendDisabledError";
  }
}

export function applySendConfig(config: SendConfig) {
  closeMailTransport();
  current = config;
}

function getTransporter() {
  if (!current.enabled) throw new MailSendDisabledError(current.issues);
  transporter ??= createMailTransport(current.smtp);
  return { transporter, from: current.from };
}

export async function sendMail({ to, subject, html, text, attachments }: OutgoingMail) {
  const { transporter, from } = getTransporter();
  return transporter.sendMail({
    from,
    to,
    subject,
    html,
    text,
    attachments: attachments?.map((attachment) => ({
      filename: attachment.filename,
      content: Buffer.from(attachment.content, "base64"),
      contentType: attachment.contentType,
    })),
  });
}

export function closeMailTransport() {
  transporter?.close();
  transporter = undefined;
}
