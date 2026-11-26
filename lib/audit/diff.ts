import { isSecretField, REDACTED, redactDeep } from "./redact";

/**
 * `changes` da auditoria: só os campos alterados, `{ campo: { before, after } }`.
 * Segredos alterados aparecem como "[REDACTED]" dos dois lados (fica
 * registrado QUE mudou, nunca o valor). Strings longas são cortadas.
 */
export type AuditChange = { before: unknown; after: unknown };
export type AuditChanges = Record<string, AuditChange>;

function normalize(value: unknown): unknown {
  return redactDeep(value);
}

function same(a: unknown, b: unknown) {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

export function diffChanges(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
  options: { fields?: readonly string[]; secretFields?: readonly string[] } = {},
): AuditChanges {
  const fields = options.fields ?? [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  const changes: AuditChanges = {};
  for (const field of fields) {
    const previous = before?.[field];
    const next = after?.[field];
    if (same(previous, next)) continue;
    changes[field] = isSecretField(field, options.secretFields)
      ? { before: REDACTED, after: REDACTED }
      : { before: normalize(previous ?? null), after: normalize(next ?? null) };
  }
  return changes;
}

export function hasChanges(changes: AuditChanges) {
  return Object.keys(changes).length > 0;
}
