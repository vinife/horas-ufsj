import { z } from "zod";
import { trimmedString } from "./common.schema";

/** Data "AAAA-MM-DD" (interpretada no fuso de São Paulo). */
const dayString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use o formato AAAA-MM-DD.")
  .optional()
  .or(z.literal("").transform(() => undefined));

const optionalText = (max: number) =>
  trimmedString
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

export const AUDIT_OUTCOMES = ["success", "denied", "error"] as const;

export const auditFiltersSchema = z.object({
  from: dayString,
  to: dayString,
  actorId: optionalText(100),
  /** Prefixo da ação, ex.: "certificate" ou "settings.mail". */
  action: optionalText(100),
  entityType: optionalText(60),
  entityId: optionalText(100),
  outcome: z.enum(AUDIT_OUTCOMES).optional().or(z.literal("").transform(() => undefined)),
});

export const auditListSchema = auditFiltersSchema.extend({
  /** `seq` do último registro da página anterior (paginação por cursor). */
  cursor: z
    .string()
    .regex(/^\d{1,19}$/)
    .optional(),
  limit: z.number().int().min(1).max(100).default(25),
});

export const entityHistorySchema = z.object({
  entityType: z.enum(["User", "Certificate", "ExtensionProject", "Internship", "SystemSetting"]),
  entityId: trimmedString.min(1).max(100),
});

export type AuditFilters = z.infer<typeof auditFiltersSchema>;
export type AuditListInput = z.infer<typeof auditListSchema>;
export type EntityHistoryInput = z.infer<typeof entityHistorySchema>;
