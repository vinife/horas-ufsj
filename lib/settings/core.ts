import { isEncrypted } from "./crypto";
import type { SettingDefinition } from "./types";

/**
 * Lógica pura das configurações (sem banco/Redis): mescla com padrões e .env,
 * criptografia dos campos secretos, diferença para a auditoria e a visão
 * enviada ao navegador. Testada em core.test.ts; server.ts faz a ligação.
 */

type Env = Record<string, string | undefined>;
type Plain = Record<string, unknown>;
type AnyDefinition = SettingDefinition<Plain>;

export type SecretCipher = {
  encrypt(plain: string): string;
  decrypt(stored: string): string;
};

export type Warn = (message: string, fields?: Record<string, unknown>) => void;

function isPlainObject(value: unknown): value is Plain {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function getPath(source: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (current, part) => (isPlainObject(current) ? current[part] : undefined),
    source,
  );
}

export function setPath(target: Plain, path: string, value: unknown) {
  const parts = path.split(".");
  let current: Plain = target;
  for (const part of parts.slice(0, -1)) {
    if (!isPlainObject(current[part])) current[part] = {};
    current = current[part] as Plain;
  }
  current[parts[parts.length - 1]] = value;
}

/** Mescla objetos (recursivo); `undefined` não sobrescreve. */
export function deepMerge<T>(base: T, override: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return (override === undefined ? base : override) as T;
  }
  const result: Plain = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    result[key] = key in base ? deepMerge(base[key], value) : value;
  }
  return result as T;
}

/** Caminhos das folhas que mudaram (para a auditoria: nunca os valores). */
export function changedPaths(before: unknown, after: unknown, prefix = ""): string[] {
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].flatMap((key) =>
      changedPaths(before[key], after[key], prefix ? `${prefix}.${key}` : key),
    );
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [prefix];
}

function decryptStored(
  definition: AnyDefinition,
  stored: Plain,
  cipher: SecretCipher | null,
  warn: Warn,
) {
  const value = clone(stored);
  for (const path of definition.secretFields) {
    const raw = getPath(value, path);
    if (typeof raw !== "string" || !raw || !isEncrypted(raw)) continue;
    try {
      if (!cipher) throw new Error("sem chave");
      setPath(value, path, cipher.decrypt(raw));
    } catch {
      warn("Campo secreto não pôde ser decifrado; usando o valor do .env, se houver", {
        setting: definition.key,
        field: path,
      });
      setPath(value, path, "");
    }
  }
  return value;
}

/**
 * Valor em vigor: padrões ← (banco OU .env). Segredo vazio no banco cai no
 * .env (ex.: servidor sem SETTINGS_ENCRYPTION_KEY). Valor inválido gera aviso
 * e cai no .env/padrão — nunca lança.
 */
export function resolveSetting<T extends Plain>(
  definition: SettingDefinition<T>,
  stored: unknown,
  env: Env,
  cipher: SecretCipher | null,
  warn: Warn,
): T {
  const def = definition as unknown as AnyDefinition;
  const base = def.defaults();
  const fromEnv = def.envFallback?.(env) ?? {};
  const fallback = deepMerge(base, fromEnv);

  let merged: Plain = fallback;
  if (isPlainObject(stored)) {
    merged = deepMerge(base, decryptStored(def, stored, cipher, warn));
    for (const path of def.secretFields) {
      if (!getPath(merged, path)) {
        const envValue = getPath(fromEnv, path);
        if (typeof envValue === "string" && envValue) setPath(merged, path, envValue);
      }
    }
  }

  const parsed = def.schema.safeParse(merged);
  if (parsed.success) return parsed.data as T;

  warn("Configuração inválida no banco; usando .env/padrão", {
    setting: def.key,
    fields: parsed.error.issues.map((issue) => issue.path.join(".")),
  });
  const parsedFallback = def.schema.safeParse(fallback);
  return (parsedFallback.success ? parsedFallback.data : base) as T;
}

export class SecretWithoutKeyError extends Error {
  constructor(public readonly field: string) {
    super(`Não é possível salvar o campo secreto "${field}" sem SETTINGS_ENCRYPTION_KEY.`);
    this.name = "SecretWithoutKeyError";
  }
}

/**
 * Prepara a gravação. `input` já validado; segredo vazio = manter o atual,
 * `clearSecrets` = apagar. Sem chave de criptografia, segredos não são
 * gravados (continuam vindo do .env) e digitar um novo é erro.
 */
export function prepareForSave<T extends Plain>(
  definition: SettingDefinition<T>,
  input: T,
  current: T,
  options: { cipher: SecretCipher | null; clearSecrets?: readonly string[] },
) {
  const next = clone(input) as Plain;
  const typed = new Set<string>();
  for (const path of definition.secretFields) {
    if (options.clearSecrets?.includes(path)) {
      setPath(next, path, "");
    } else if (getPath(input, path) === "" || getPath(input, path) === undefined) {
      setPath(next, path, getPath(current, path) ?? "");
    } else {
      typed.add(path);
    }
  }

  const changedFields = changedPaths(current, next);

  const stored = clone(next);
  for (const path of definition.secretFields) {
    const value = getPath(next, path);
    if (typeof value !== "string" || !value) continue;
    if (options.cipher) {
      setPath(stored, path, options.cipher.encrypt(value));
    } else if (typed.has(path)) {
      throw new SecretWithoutKeyError(path);
    } else {
      setPath(stored, path, "");
    }
  }

  return { value: next as T, stored, changedFields };
}

/** O que vai para o navegador: segredos sempre vazios + se há valor salvo. */
export function toClientValue<T extends Plain>(definition: SettingDefinition<T>, value: T) {
  const safe = clone(value) as Plain;
  const secrets: Record<string, boolean> = {};
  for (const path of definition.secretFields) {
    const secret = getPath(safe, path);
    secrets[path] = typeof secret === "string" && secret.length > 0;
    setPath(safe, path, "");
  }
  return { value: safe as T, secrets };
}
