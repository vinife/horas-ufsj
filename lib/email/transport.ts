import nodemailer from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import type { SmtpConfig } from "./config";

/** Opções do Nodemailer montadas só a partir da configuração. */
export function buildTransportOptions(smtp: SmtpConfig): SMTPTransport.Options {
  const base: SMTPTransport.Options = {
    host: smtp.host,
    port: smtp.port,
    // true = SSL direto (465); false = STARTTLS quando o servidor oferecer
    secure: smtp.secure,
    ignoreTLS: smtp.ignoreTLS ?? false,
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  };

  switch (smtp.auth.mode) {
    case "none":
      return base;
    case "login":
      return { ...base, auth: { user: smtp.auth.user, pass: smtp.auth.pass } };
    case "oauth2":
      return {
        ...base,
        auth: {
          type: "OAuth2",
          user: smtp.auth.user,
          clientId: smtp.auth.clientId,
          clientSecret: smtp.auth.clientSecret,
          refreshToken: smtp.auth.refreshToken,
        },
      };
    case "service-account":
      // Conta de serviço do Google Workspace com delegação em todo o
      // domínio: personifica `user` (XOAUTH2 2-legged).
      return {
        ...base,
        auth: {
          type: "OAuth2",
          user: smtp.auth.user,
          serviceClient: smtp.auth.serviceClient,
          privateKey: smtp.auth.privateKey,
        },
      };
  }
}

export function createMailTransport(smtp: SmtpConfig) {
  return nodemailer.createTransport(buildTransportOptions(smtp));
}
