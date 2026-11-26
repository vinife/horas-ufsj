/**
 * Redação central de segredos para a auditoria e os logs operacionais.
 * Um campo é secreto se o NOME (ou o último trecho do caminho, ex.:
 * "boxes.COMPLEMENTAR.pass") bater com a lista abaixo, ou se estiver na
 * lista explícita passada pelo chamador (ex.: `secretFields` das
 * configurações). Valores secretos viram "[REDACTED]".
 */

export const REDACTED = "[REDACTED]";

const SECRET_NAME =
  /(pass(word|wd)?|secret|token|private[-_]?key|api[-_]?key|encryption[-_]?key|authorization|credentials?|cookie|session[-_]?id)$/i;

export function isSecretField(path: string, explicit: readonly string[] = []) {
  if (explicit.includes(path)) return true;
  const last = path.split(".").pop() ?? path;
  return SECRET_NAME.test(last) || SECRET_NAME.test(path.replace(/\./g, ""));
}

const MAX_STRING = 500;
const MAX_DEPTH = 6;

/** Cópia redigida e enxuta (strings longas cortadas) de um valor qualquer. */
export function redactDeep(value: unknown, explicit: readonly string[] = [], path = "", depth = 0): unknown {
  if (value === undefined) return null;
  if (value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return { name: value.name, message: redactDeep(value.message) };
  if (depth >= MAX_DEPTH) return "[…]";
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => redactDeep(item, explicit, path, depth + 1));
  if (typeof value === "object") {
    const decimal = value as { toFixed?: unknown; d?: unknown };
    if (typeof decimal.toFixed === "function" && "d" in decimal) return String(value);
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => {
        const childPath = path ? `${path}.${key}` : key;
        return [key, isSecretField(childPath, explicit) ? REDACTED : redactDeep(item, explicit, childPath, depth + 1)];
      }),
    );
  }
  return String(value);
}

/** "ana.silva@ufsj.edu.br" → "a***@ufsj.edu.br" (minimização na auditoria). */
export function maskEmail(email: string | null | undefined) {
  if (!email) return null;
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  return `${local.slice(0, 1)}***@${domain}`;
}
