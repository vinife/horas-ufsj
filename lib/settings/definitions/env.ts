/**
 * Leitura tolerante do .env para os valores iniciais das configurações:
 * valor ausente, vazio ou inválido = não informado (nunca lança erro).
 */
type Env = Record<string, string | undefined>;

export function envString(env: Env, name: string) {
  return env[name]?.trim() || undefined;
}

export function envBool(env: Env, name: string) {
  const value = envString(env, name)?.toLowerCase();
  if (value === undefined) return undefined;
  if (["true", "1", "yes"].includes(value)) return true;
  if (["false", "0", "no"].includes(value)) return false;
  return undefined;
}

export function envInt(env: Env, name: string) {
  const value = envString(env, name);
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

/** Remove as chaves `undefined` (para não sobrescrever padrões na mescla). */
export function compact<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

/** Extrai o endereço de `"Nome" <email@x>` ou devolve o próprio texto. */
export function extractAddress(from: string) {
  return /<([^>]+)>/.exec(from)?.[1]?.trim() ?? from.trim();
}
