import { z } from "zod";
import { INBOX_MODALITIES } from "@/lib/settings/definitions/mail-inboxes";
import { SETTING_KEYS } from "@/lib/settings/registry";

export const settingKeySchema = z.enum(SETTING_KEYS as [string, ...string[]], {
  error: "Configuração desconhecida.",
});

/** Envelope da gravação; o `value` é validado com o schema da própria seção. */
export const saveSettingSchema = z.object({
  key: settingKeySchema,
  value: z.unknown(),
  expectedVersion: z.number().int().min(0),
  clearSecrets: z.array(z.string().max(200)).max(20).default([]),
});

/** Filas exibidas em Configurações → Status (com "Reprocessar falhas"). */
export const STATUS_QUEUES = [
  "send-mail",
  "mail-inbox",
  "scheduled-emails",
  "settings-test-mail",
  "certificados",
  "db-backup",
] as const;
export type StatusQueue = (typeof STATUS_QUEUES)[number];

export const connectionTestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("smtp"), value: z.unknown() }),
  z.object({ kind: z.literal("inbox"), modality: z.enum(INBOX_MODALITIES), value: z.unknown() }),
]);

export const connectionTestIdSchema = z.string().trim().min(1).max(100);

export const retryFailedSchema = z.object({ queue: z.enum(STATUS_QUEUES) });
