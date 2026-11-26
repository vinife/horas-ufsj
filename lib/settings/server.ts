import "server-only";

import { Prisma } from "@prisma/client";
import { audit } from "@/lib/audit/audit";
import type { AuditChanges } from "@/lib/audit/diff";
import { isSecretField, REDACTED, redactDeep } from "@/lib/audit/redact";
import { db } from "@/lib/db";
import { createLogger } from "@/lib/email/logger";
import { getRedis } from "@/lib/redis";
import { conflict, DomainError } from "@/lib/server/errors";
import {
  getPath,
  prepareForSave,
  resolveSetting,
  SecretWithoutKeyError,
  toClientValue,
  type SecretCipher,
} from "./core";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "./crypto";
import { SETTINGS, type SettingKey, type SettingValues } from "./registry";
import type { SettingClientView } from "./types";

/**
 * Leitura e gravação das configurações do sistema.
 *   getSetting:  cache no Redis → banco → .env → padrão (validado com zod)
 *   saveSetting: valida, criptografa segredos, incrementa `version`, grava a
 *                auditoria, invalida o cache e publica `settings:changed`.
 * O cache guarda o valor como está no banco (segredos ainda criptografados).
 */

export const SETTINGS_CHANGED_CHANNEL = "settings:changed";
const CACHE_PREFIX = "settings:v:";
const CACHE_TTL_SECONDS = 300;

const log = createLogger("Settings");

type StoredRow = { value: unknown; version: number; updatedAt: string | null } | null;

function cipher(): SecretCipher | null {
  return hasEncryptionKey()
    ? { encrypt: (plain) => encryptSecret(plain), decrypt: (stored) => decryptSecret(stored) }
    : null;
}

async function readCache(key: SettingKey): Promise<StoredRow | undefined> {
  try {
    const redis = await getRedis();
    const cached = await redis.get(`${CACHE_PREFIX}${key}`);
    return cached ? (JSON.parse(cached) as StoredRow) : undefined;
  } catch {
    return undefined;
  }
}

async function writeCache(key: SettingKey, row: StoredRow) {
  try {
    const redis = await getRedis();
    await redis.set(`${CACHE_PREFIX}${key}`, JSON.stringify(row), { EX: CACHE_TTL_SECONDS });
  } catch {
    // Cache é só otimização.
  }
}

async function readStored(key: SettingKey, { fresh = false } = {}): Promise<StoredRow> {
  if (!fresh) {
    const cached = await readCache(key);
    if (cached !== undefined) return cached;
  }
  const row = await db.systemSetting.findUnique({
    where: { key },
    select: { value: true, version: true, updatedAt: true },
  });
  const stored: StoredRow = row
    ? { value: row.value, version: row.version, updatedAt: row.updatedAt.toISOString() }
    : null;
  await writeCache(key, stored);
  return stored;
}

function resolve<K extends SettingKey>(key: K, stored: StoredRow): SettingValues[K] {
  return resolveSetting(
    SETTINGS[key],
    stored?.value ?? null,
    process.env,
    cipher(),
    (msg, fields) => log.warn(msg, fields),
  );
}

/** Valor em vigor (nunca lança: em último caso devolve o padrão). */
export async function getSetting<K extends SettingKey>(
  key: K,
  options: { fresh?: boolean } = {},
): Promise<SettingValues[K]> {
  try {
    return resolve(key, await readStored(key, options));
  } catch (error) {
    log.error("Falha ao ler a configuração; usando .env/padrão", { setting: key, error });
    return resolve(key, null);
  }
}

/** Versões salvas (0 = nunca salva). Usado pelo mail-worker para detectar mudanças. */
export async function getSettingVersions(keys: readonly SettingKey[]) {
  const rows = await db.systemSetting.findMany({
    where: { key: { in: [...keys] } },
    select: { key: true, version: true },
  });
  return Object.fromEntries(
    keys.map((key) => [key, rows.find((row) => row.key === key)?.version ?? 0]),
  ) as Record<SettingKey, number>;
}

export async function getSettingForClient<K extends SettingKey>(
  key: K,
): Promise<SettingClientView<SettingValues[K]>> {
  const stored = await readStored(key, { fresh: true });
  const { value, secrets } = toClientValue(SETTINGS[key], resolve(key, stored));
  return {
    value,
    secrets,
    version: stored?.version ?? 0,
    saved: stored !== null,
    updatedAt: stored?.updatedAt ?? null,
  };
}

async function invalidate(key: SettingKey, version: number) {
  try {
    const redis = await getRedis();
    await redis.del(`${CACHE_PREFIX}${key}`);
    await redis.publish(SETTINGS_CHANGED_CHANNEL, JSON.stringify({ key, version }));
  } catch (error) {
    // O mail-worker também confere as versões periodicamente.
    log.warn("Não foi possível avisar a mudança pelo Redis", { setting: key, error });
  }
}

/** Antes → depois de cada campo alterado; segredos só como "[REDACTED]". */
function settingChanges(
  fields: readonly string[],
  before: unknown,
  after: unknown,
  secretFields: readonly string[],
): AuditChanges {
  return Object.fromEntries(
    fields.map((field) =>
      isSecretField(field, secretFields)
        ? [field, { before: REDACTED, after: REDACTED }]
        : [field, { before: redactDeep(getPath(before, field) ?? null), after: redactDeep(getPath(after, field) ?? null) }],
    ),
  );
}

export async function saveSetting<K extends SettingKey>(
  key: K,
  input: SettingValues[K],
  options: {
    admin: { id: string; name: string | null };
    /** Versão que o formulário carregou (0 = nunca salva); diferente = conflito */
    expectedVersion: number;
    clearSecrets?: readonly string[];
  },
) {
  const definition = SETTINGS[key];
  const stored = await readStored(key, { fresh: true });
  const currentVersion = stored?.version ?? 0;
  if (currentVersion !== options.expectedVersion) {
    throw conflict("Outra pessoa alterou esta configuração. Recarregue a página para ver a versão atual.");
  }

  const current = resolve(key, stored);
  let prepared: ReturnType<typeof prepareForSave<SettingValues[K]>>;
  try {
    prepared = prepareForSave(definition, input, current, {
      cipher: cipher(),
      clearSecrets: options.clearSecrets,
    });
  } catch (error) {
    if (error instanceof SecretWithoutKeyError) {
      throw new DomainError(
        "Senhas e tokens só podem ser salvos com a chave de criptografia configurada (SETTINGS_ENCRYPTION_KEY).",
        400,
      );
    }
    throw error;
  }

  if (prepared.changedFields.length === 0 && stored !== null) {
    return { version: currentVersion, changedFields: [] as string[] };
  }

  const value = prepared.stored as Prisma.InputJsonValue;
  const version = await db.$transaction(async (tx) => {
    let nextVersion: number;
    if (stored === null) {
      // create falha (P2002) se outra gravação criou a linha ao mesmo tempo.
      await tx.systemSetting.create({
        data: { key, value, version: 1, updatedById: options.admin.id },
      });
      nextVersion = 1;
    } else {
      const updated = await tx.systemSetting.updateMany({
        where: { key, version: currentVersion },
        data: { value, version: { increment: 1 }, updatedById: options.admin.id },
      });
      if (updated.count === 0) {
        throw conflict("Outra pessoa alterou esta configuração. Recarregue a página para ver a versão atual.");
      }
      nextVersion = currentVersion + 1;
    }
    await audit(tx, {
      action: `settings.${key}.update`,
      entityType: "SystemSetting",
      entityId: key,
      changes: settingChanges(prepared.changedFields, current, prepared.value, definition.secretFields),
      metadata: { version: nextVersion },
      actor: { type: "user", id: options.admin.id, label: options.admin.name ?? options.admin.id },
    });
    return nextVersion;
  }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw conflict("Outra pessoa alterou esta configuração. Recarregue a página para ver a versão atual.");
    }
    throw error;
  });

  await invalidate(key, version);
  log.info("Configuração salva", {
    setting: key,
    version,
    campos: prepared.changedFields,
    adminId: options.admin.id,
  });
  return { version, changedFields: prepared.changedFields };
}

/**
 * Grava o valor vindo do .env para as configurações ainda não salvas (só na
 * primeira vez). Chamado pelo seed e na subida do mail-worker.
 */
export async function importSettingsFromEnv(keys: readonly SettingKey[] = ["mail.smtp", "mail.inboxes"]) {
  const imported: SettingKey[] = [];
  for (const key of keys) {
    const definition = SETTINGS[key];
    if (!definition.envFallback) continue;
    const exists = await db.systemSetting.findUnique({ where: { key }, select: { key: true } });
    if (exists) continue;

    const value = resolve(key, null);
    // Segredos importados sem chave ficam vazios no banco e seguem vindo do .env.
    // (segredos em branco no input = "manter o atual", que é o do .env)
    const { stored } = prepareForSave(definition, toClientValue(definition, value).value, value, {
      cipher: cipher(),
    });
    try {
      await db.systemSetting.create({
        data: { key, value: stored as Prisma.InputJsonValue, version: 1 },
      });
      imported.push(key);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
    await invalidate(key, 1);
  }
  if (imported.length > 0) log.info("Configurações importadas do .env", { chaves: imported });
  return imported;
}
