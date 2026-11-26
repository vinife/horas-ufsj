import { z } from "zod";
import type { SettingDefinition } from "../types";
import { compact, envBool, envInt, envString } from "./env";

export const SMTP_AUTH_MODES = ["login", "none", "oauth2", "service-account"] as const;
export type SmtpAuthMode = (typeof SMTP_AUTH_MODES)[number];

export const SMTP_SECURITY_MODES = ["ssl", "starttls", "none"] as const;
export type SmtpSecurity = (typeof SMTP_SECURITY_MODES)[number];

export const smtpSettingSchema = z.object({
  enabled: z.boolean(),
  host: z.string().trim().max(255),
  port: z
    .number({ error: "Informe a porta." })
    .int("A porta deve ser um número inteiro.")
    .min(1, "Porta inválida.")
    .max(65535, "Porta inválida."),
  /** ssl = SSL direto (465); starttls = STARTTLS quando oferecido; none = sem TLS */
  security: z.enum(SMTP_SECURITY_MODES),
  authMode: z.enum(SMTP_AUTH_MODES),
  user: z.string().trim().max(320),
  pass: z.string().max(4096),
  oauthClientId: z.string().trim().max(1024),
  oauthClientSecret: z.string().max(4096),
  oauthRefreshToken: z.string().max(4096),
  serviceAccountClientId: z.string().trim().max(1024),
  serviceAccountPrivateKey: z.string().max(16384),
  /** Remetente: "Nome <email@dominio>" ou só o e-mail */
  from: z.string().trim().max(320),
});

export type SmtpSetting = z.infer<typeof smtpSettingSchema>;

function serviceAccountFromBase64(base64: string | undefined) {
  if (!base64) return undefined;
  try {
    const json = JSON.parse(Buffer.from(base64, "base64").toString("utf-8"));
    return {
      clientId: typeof json.client_id === "string" ? json.client_id : undefined,
      privateKey: typeof json.private_key === "string" ? json.private_key : undefined,
    };
  } catch {
    return undefined;
  }
}

export const smtpSetting: SettingDefinition<SmtpSetting> = {
  key: "mail.smtp",
  label: "Envio de e-mail",
  schema: smtpSettingSchema,
  secretFields: ["pass", "oauthClientSecret", "oauthRefreshToken", "serviceAccountPrivateKey"],
  defaults: () => ({
    enabled: true,
    host: "",
    port: 587,
    security: "starttls",
    authMode: "login",
    user: "",
    pass: "",
    oauthClientId: "",
    oauthClientSecret: "",
    oauthRefreshToken: "",
    serviceAccountClientId: "",
    serviceAccountPrivateKey: "",
    from: "",
  }),
  envFallback: (env) => {
    const port = envInt(env, "SMTP_PORT");
    const secure = envBool(env, "SMTP_SECURE");
    const authMode = envString(env, "SMTP_AUTH")?.toLowerCase();
    const sa = serviceAccountFromBase64(envString(env, "GOOGLE_SERVICE_ACCOUNT_BASE64"));
    return compact({
      enabled: envBool(env, "MAIL_ENABLED_SEND"),
      host: envString(env, "SMTP_HOST"),
      port,
      security:
        secure === true || (secure === undefined && port === 465)
          ? ("ssl" as const)
          : secure === false || port !== undefined
            ? ("starttls" as const)
            : undefined,
      authMode: SMTP_AUTH_MODES.find((mode) => mode === authMode),
      user: envString(env, "SMTP_USER"),
      pass: envString(env, "SMTP_PASS"),
      oauthClientId: envString(env, "SMTP_OAUTH_CLIENT_ID"),
      oauthClientSecret: envString(env, "SMTP_OAUTH_CLIENT_SECRET"),
      oauthRefreshToken: envString(env, "SMTP_OAUTH_REFRESH_TOKEN"),
      serviceAccountClientId: envString(env, "GOOGLE_SA_CLIENT_ID") ?? sa?.clientId,
      serviceAccountPrivateKey: (
        envString(env, "GOOGLE_SA_PRIVATE_KEY") ?? sa?.privateKey
      )?.replace(/\\n/g, "\n"),
      // Legado (Gmail API): remetente se MAIL_FROM faltar.
      from: envString(env, "MAIL_FROM") ?? envString(env, "GOOGLE_WORKSPACE_SENDER_EMAIL"),
    });
  },
};
