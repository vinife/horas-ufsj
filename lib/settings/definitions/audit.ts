import { z } from "zod";
import type { SettingDefinition } from "../types";

/**
 * Retenção da trilha de auditoria. O serviço `backup` roda a purga uma vez
 * por dia (audit_purge no banco) apagando o que for mais antigo que isso.
 * 0 = nunca apagar.
 */
export const DEFAULT_AUDIT_RETENTION_DAYS = 1825; // 5 anos

export const auditSettingSchema = z.object({
  retentionDays: z
    .number({ error: "Informe o prazo em dias." })
    .int("Use um número inteiro de dias.")
    .min(0, "Use 0 para nunca apagar.")
    .max(36500, "Valor muito alto."),
});

export type AuditSetting = z.infer<typeof auditSettingSchema>;

export const auditSetting: SettingDefinition<AuditSetting> = {
  key: "audit",
  label: "Auditoria",
  schema: auditSettingSchema,
  secretFields: [],
  defaults: () => ({ retentionDays: DEFAULT_AUDIT_RETENTION_DAYS }),
};
