/**
 * Logger do mail-worker e dos serviços de e-mail: o mesmo log operacional
 * do resto do sistema (lib/logger.ts, pino, JSON no stdout, segredos
 * redigidos). Mantido aqui para os imports existentes.
 */
import { redactDeep } from "@/lib/audit/redact";

export { createLogger, type Logger } from "@/lib/logger";

/** Cópia redigida de um objeto (segredos viram "[REDACTED]"). */
export const redactForLog = (value: unknown) => redactDeep(value);
