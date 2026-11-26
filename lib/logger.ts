import pino from "pino";
import { getRequestContext } from "@/lib/audit/context";
import { redactDeep } from "@/lib/audit/redact";

/**
 * Log operacional: uma linha JSON por evento no stdout (pino), lida com
 * `docker compose logs -f <serviço>`. Serve para depurar — NÃO substitui a
 * trilha de auditoria (lib/audit), que fica no banco.
 *
 * Campos fixos: level, time, service (SERVICE_NAME: web, mail-worker,
 * backup…), requestId (da requisição atual, quando houver), scope.
 * Campos com nome de segredo (senha, token, chave…) são redigidos em
 * qualquer nível do objeto — mesmo assim, nunca passe segredos no `msg`.
 */

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info"),
  base: { service: process.env.SERVICE_NAME ?? "web" },
  messageKey: "msg",
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label) => ({ level: label }),
    log: (object) => redactDeep(object) as Record<string, unknown>,
  },
  mixin() {
    const context = getRequestContext();
    return context ? { requestId: context.requestId } : {};
  },
});

export type LogFields = Record<string, unknown>;

/** Logger com escopo (ex.: "MailWorker"), API `log.info(msg, campos)`. */
export function createLogger(scope: string) {
  const child = logger.child({ scope });
  return {
    debug: (msg: string, fields?: LogFields) => child.debug(fields ?? {}, msg),
    info: (msg: string, fields?: LogFields) => child.info(fields ?? {}, msg),
    warn: (msg: string, fields?: LogFields) => child.warn(fields ?? {}, msg),
    error: (msg: string, fields?: LogFields) => child.error(fields ?? {}, msg),
  };
}

export type Logger = ReturnType<typeof createLogger>;
