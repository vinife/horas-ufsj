import { extractAddress } from "@/lib/settings/definitions/env";
import {
  INBOX_MODALITIES,
  INBOX_MODALITY_LABELS,
  SUPPORTED_INBOX_MODALITIES,
  type InboxesSetting,
  type InboxModality,
} from "@/lib/settings/definitions/mail-inboxes";
import type { SmtpSetting } from "@/lib/settings/definitions/mail-smtp";

export { SMTP_AUTH_MODES, type SmtpAuthMode } from "@/lib/settings/definitions/mail-smtp";
export { extractAddress };

/**
 * Converte as configurações de e-mail (Configurações → E-mail, com fallback
 * para o .env) no que o mail-worker usa. Nunca lança: o que estiver
 * incompleto fica DESATIVADO com a lista de pendências (`issues`), e o resto
 * continua funcionando — faltar senha não derruba o worker.
 */

export type SmtpConfig = {
  host: string;
  port: number;
  /** true = SSL direto (465) */
  secure: boolean;
  /** true = nunca usar STARTTLS (servidor local sem TLS, ex.: Mailpit) */
  ignoreTLS?: boolean;
  auth:
    | { mode: "none" }
    | { mode: "login"; user: string; pass: string }
    | { mode: "oauth2"; user: string; clientId: string; clientSecret: string; refreshToken: string }
    | { mode: "service-account"; user: string; serviceClient: string; privateKey: string };
};

export type SendConfig =
  | { enabled: true; from: string; smtp: SmtpConfig }
  | { enabled: false; issues: string[] };

export type MailboxConfig = {
  /** Identificador estável da caixa (registro de idempotência, lock, agendamento) */
  id: string;
  modality: InboxModality;
  /** Conta Horas UFSJ autorizada a iniciar leitura manual nesta caixa. */
  importerEmail: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  folder: string;
  pollIntervalMs: number;
  /** Exige DMARC/DKIM aprovado pelo servidor que recebeu (anti-falsificação do From) */
  requireSenderAuth: boolean;
  /** authserv-id confiável no Authentication-Results (ex.: mx.google.com) */
  authservId?: string;
};

export type InboxStatus = {
  id: string;
  modality: InboxModality;
  label: string;
  active: boolean;
  issues: string[];
};

export type InboxConfig = { mailboxes: MailboxConfig[]; statuses: InboxStatus[] };

export type MailConfig = { send: SendConfig; inbox: InboxConfig };

export function mailboxIdOf(modality: InboxModality) {
  return modality.toLowerCase();
}

export function resolveSendConfig(setting: SmtpSetting): SendConfig {
  if (!setting.enabled) return { enabled: false, issues: ["Envio desativado nas configurações."] };

  const issues: string[] = [];
  if (!setting.host) issues.push("Informe o servidor SMTP.");
  if (!setting.from) issues.push("Informe o remetente.");
  const user = setting.user || (setting.from ? extractAddress(setting.from) : "");

  let auth: SmtpConfig["auth"] | undefined;
  switch (setting.authMode) {
    case "none":
      auth = { mode: "none" };
      break;
    case "login":
      if (!setting.user) issues.push("Informe o usuário do SMTP.");
      if (!setting.pass) issues.push("Informe a senha do SMTP.");
      if (setting.user && setting.pass) auth = { mode: "login", user: setting.user, pass: setting.pass };
      break;
    case "oauth2":
      if (!user) issues.push("Informe o usuário do SMTP.");
      if (!setting.oauthClientId) issues.push("Informe o client ID do OAuth2.");
      if (!setting.oauthClientSecret) issues.push("Informe o client secret do OAuth2.");
      if (!setting.oauthRefreshToken) issues.push("Informe o refresh token do OAuth2.");
      if (user && setting.oauthClientId && setting.oauthClientSecret && setting.oauthRefreshToken) {
        auth = {
          mode: "oauth2",
          user,
          clientId: setting.oauthClientId,
          clientSecret: setting.oauthClientSecret,
          refreshToken: setting.oauthRefreshToken,
        };
      }
      break;
    case "service-account":
      if (!user) issues.push("Informe o usuário do SMTP.");
      if (!setting.serviceAccountClientId) issues.push("Informe o client ID da conta de serviço.");
      if (!setting.serviceAccountPrivateKey) issues.push("Informe a chave privada da conta de serviço.");
      if (user && setting.serviceAccountClientId && setting.serviceAccountPrivateKey) {
        auth = {
          mode: "service-account",
          user,
          serviceClient: setting.serviceAccountClientId,
          privateKey: setting.serviceAccountPrivateKey.replace(/\\n/g, "\n"),
        };
      }
      break;
  }

  if (issues.length > 0 || !auth) return { enabled: false, issues };
  return {
    enabled: true,
    from: setting.from,
    smtp: {
      host: setting.host,
      port: setting.port,
      secure: setting.security === "ssl",
      ...(setting.security === "none" ? { ignoreTLS: true } : {}),
      auth,
    },
  };
}

export function resolveInboxes(setting: InboxesSetting): InboxConfig {
  const mailboxes: MailboxConfig[] = [];
  const statuses: InboxStatus[] = [];

  for (const modality of INBOX_MODALITIES) {
    const box = setting.boxes[modality];
    const id = mailboxIdOf(modality);
    const label = INBOX_MODALITY_LABELS[modality];
    if (!box.enabled) {
      statuses.push({ id, modality, label, active: false, issues: ["Caixa desativada."] });
      continue;
    }

    const issues: string[] = [];
    const supported = (SUPPORTED_INBOX_MODALITIES as readonly string[]).includes(modality);
    if (!supported) issues.push("A leitura desta caixa ainda não é suportada.");
    if (!box.host) issues.push("Informe o servidor IMAP.");
    if (!box.user) issues.push("Informe o usuário da caixa.");
    if (!box.pass) issues.push("Informe a senha da caixa.");
    if (setting.requireSenderAuth && !setting.authservId) {
      issues.push("Informe o authserv-id (ex.: mx.google.com) ou desative a verificação do remetente.");
    }

    if (issues.length > 0 || !supported) {
      statuses.push({ id, modality, label, active: false, issues });
      continue;
    }
    statuses.push({ id, modality, label, active: true, issues: [] });
    mailboxes.push({
      id,
      modality: modality as MailboxConfig["modality"],
      importerEmail: box.importerEmail.trim().toLowerCase(),
      host: box.host,
      port: box.port,
      secure: box.secure,
      user: box.user,
      pass: box.pass,
      folder: box.folder,
      pollIntervalMs: box.pollIntervalSec * 1000,
      requireSenderAuth: setting.requireSenderAuth,
      authservId: setting.authservId || undefined,
    });
  }

  return { mailboxes, statuses };
}

export function resolveMailConfig(smtp: SmtpSetting, inboxes: InboxesSetting): MailConfig {
  return { send: resolveSendConfig(smtp), inbox: resolveInboxes(inboxes) };
}
