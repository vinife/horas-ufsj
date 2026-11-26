import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Criptografia dos campos secretos das configurações (senhas, tokens, chave
 * privada): AES-256-GCM com IV aleatório. A chave fica em
 * SETTINGS_ENCRYPTION_KEY (32 bytes em base64: `openssl rand -base64 32`).
 *
 * Formato gravado: `v1:<iv>:<tag>:<cifra>` (partes em base64).
 */

const PREFIX = "v1";
const IV_BYTES = 12;

export class SettingsCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SettingsCryptoError";
  }
}

export function parseEncryptionKey(raw: string | undefined): Buffer | null {
  const value = raw?.trim();
  if (!value) return null;
  const key = Buffer.from(value, "base64");
  return key.length === 32 ? key : null;
}

function currentKey() {
  return parseEncryptionKey(process.env.SETTINGS_ENCRYPTION_KEY);
}

export function hasEncryptionKey() {
  return currentKey() !== null;
}

export function isEncrypted(value: string) {
  return value.startsWith(`${PREFIX}:`);
}

export function encryptSecret(plain: string, key: Buffer | null = currentKey()) {
  if (!key) {
    throw new SettingsCryptoError(
      "SETTINGS_ENCRYPTION_KEY ausente ou inválida (precisa ter 32 bytes em base64).",
    );
  }
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString("base64"), tag.toString("base64"), encrypted.toString("base64")].join(":");
}

export function decryptSecret(stored: string, key: Buffer | null = currentKey()) {
  if (!key) throw new SettingsCryptoError("SETTINGS_ENCRYPTION_KEY ausente ou inválida.");
  const [prefix, iv, tag, data] = stored.split(":");
  if (prefix !== PREFIX || !iv || !tag || data === undefined) {
    throw new SettingsCryptoError("Valor criptografado em formato desconhecido.");
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(data, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SettingsCryptoError(
      "Não foi possível decifrar (chave diferente da usada para gravar ou valor adulterado).",
    );
  }
}
