import { z } from "zod";
import type { SettingDefinition } from "../types";
import { compact, envBool, envInt, envString } from "./env";

export const INBOX_MODALITIES = ["COMPLEMENTAR", "EXTENSAO", "ESTAGIO"] as const;
export type InboxModality = (typeof INBOX_MODALITIES)[number];

/** Modalidades cuja caixa o mail-worker já sabe importar. */
export const SUPPORTED_INBOX_MODALITIES = INBOX_MODALITIES satisfies readonly InboxModality[];

export const DEFAULT_IMPORTER_EMAILS: Record<InboxModality, string> = {
  COMPLEMENTAR: "atvcomp_ccomp@ufsj.edu.br",
  EXTENSAO: "extensao_ccomp@ufsj.edu.br",
  ESTAGIO: "estagio_ccomp@ufsj.edu.br",
};

export const INBOX_MODALITY_LABELS: Record<InboxModality, string> = {
  COMPLEMENTAR: "Horas complementares",
  EXTENSAO: "Extensão",
  ESTAGIO: "Estágio",
};

export const MIN_POLL_INTERVAL_SEC = 10;

const inboxSchema = z.object({
  enabled: z.boolean(),
  importerEmail: z.union([z.string().trim().email(), z.literal("")]),
  host: z.string().trim().max(255),
  port: z
    .number({ error: "Informe a porta." })
    .int("A porta deve ser um número inteiro.")
    .min(1, "Porta inválida.")
    .max(65535, "Porta inválida."),
  /** true = SSL direto (993) */
  secure: z.boolean(),
  user: z.string().trim().max(320),
  pass: z.string().max(4096),
  folder: z.string().trim().min(1, "Informe a pasta.").max(255),
  pollIntervalSec: z
    .number({ error: "Informe o intervalo." })
    .int("Use um número inteiro de segundos.")
    .min(MIN_POLL_INTERVAL_SEC, `O intervalo mínimo é de ${MIN_POLL_INTERVAL_SEC} segundos.`)
    .max(86_400, "O intervalo máximo é de 1 dia."),
});

export const inboxesSettingSchema = z.object({
  /** Exige DMARC/DKIM aprovado pelo servidor que recebeu (anti-falsificação do remetente) */
  requireSenderAuth: z.boolean(),
  /** authserv-id confiável no Authentication-Results (ex.: mx.google.com) */
  authservId: z.string().trim().max(255),
  boxes: z.object({
    COMPLEMENTAR: inboxSchema,
    EXTENSAO: inboxSchema,
    ESTAGIO: inboxSchema,
  }),
});

export type InboxSetting = z.infer<typeof inboxSchema>;
export type InboxesSetting = z.infer<typeof inboxesSettingSchema>;

function defaultBox(modality: InboxModality): InboxSetting {
  return {
    enabled: false,
    importerEmail: DEFAULT_IMPORTER_EMAILS[modality],
    host: "",
    port: 993,
    secure: true,
    user: "",
    pass: "",
    folder: "INBOX",
    pollIntervalSec: 60,
  };
}

/** Lê a caixa de complementares do IMAP_MAILBOXES legado (JSON), se houver. */
function legacyComplementarBox(raw: string | undefined) {
  if (!raw) return undefined;
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return undefined;
    const box = list.find((item) => item?.modality === "COMPLEMENTAR");
    if (!box) return undefined;
    return {
      user: typeof box.user === "string" ? box.user : undefined,
      pass: typeof box.pass === "string" ? box.pass : undefined,
      folder: typeof box.folder === "string" ? box.folder : undefined,
    };
  } catch {
    return undefined;
  }
}

export const inboxesSetting: SettingDefinition<InboxesSetting> = {
  key: "mail.inboxes",
  label: "Caixas de entrada",
  schema: inboxesSettingSchema,
  secretFields: INBOX_MODALITIES.map((modality) => `boxes.${modality}.pass`),
  defaults: () => ({
    requireSenderAuth: true,
    authservId: "",
    boxes: {
      COMPLEMENTAR: defaultBox("COMPLEMENTAR"),
      EXTENSAO: defaultBox("EXTENSAO"),
      ESTAGIO: defaultBox("ESTAGIO"),
    },
  }),
  envFallback: (env) => {
    const legacy = legacyComplementarBox(envString(env, "IMAP_MAILBOXES"));
    const intervalMs = envInt(env, "IMAP_POLL_INTERVAL_MS");
    return compact({
      requireSenderAuth: envBool(env, "IMAP_REQUIRE_SENDER_AUTH"),
      authservId: envString(env, "IMAP_AUTHSERV_ID"),
      boxes: {
        COMPLEMENTAR: compact({
          enabled: envBool(env, "MAIL_ENABLED_INBOX"),
          host: envString(env, "IMAP_HOST"),
          port: envInt(env, "IMAP_PORT"),
          secure: envBool(env, "IMAP_SECURE"),
          user: legacy?.user ?? envString(env, "SMTP_USER"),
          pass: legacy?.pass ?? envString(env, "SMTP_PASS"),
          folder: legacy?.folder,
          pollIntervalSec: intervalMs ? Math.max(MIN_POLL_INTERVAL_SEC, Math.round(intervalMs / 1000)) : undefined,
        }),
      },
    });
  },
};
