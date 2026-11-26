import { createCipheriv, createDecipheriv, randomBytes, type DecipherGCM } from "node:crypto";
import { Transform, type TransformCallback } from "node:stream";

/**
 * Criptografia dos arquivos de backup em stream (AES-256-GCM).
 *
 * Formato: "HUB1" (4 bytes) + IV (12) + texto cifrado + tag GCM (16).
 * A chave é BACKUP_ENCRYPTION_KEY (32 bytes em base64), separada da chave das
 * configurações: sem ela não há como restaurar, então guarde-a fora do servidor.
 *
 * Atenção: a decifragem só autentica no fim. Grave a saída num arquivo
 * temporário e só use-o depois que o stream terminar sem erro.
 */

export const BACKUP_MAGIC = Buffer.from("HUB1");
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = BACKUP_MAGIC.length + IV_LENGTH;

export class BackupCryptoError extends Error {}

export function parseBackupKey(raw: string | undefined): Buffer | null {
  const value = raw?.trim();
  if (!value) return null;
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) {
    throw new BackupCryptoError("BACKUP_ENCRYPTION_KEY precisa ter 32 bytes em base64 (openssl rand -base64 32).");
  }
  return key;
}

export function createEncryptStream(key: Buffer): Transform {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  let headerSent = false;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback: TransformCallback) {
      if (!headerSent) {
        this.push(Buffer.concat([BACKUP_MAGIC, iv]));
        headerSent = true;
      }
      callback(null, cipher.update(chunk));
    },
    flush(callback: TransformCallback) {
      if (!headerSent) this.push(Buffer.concat([BACKUP_MAGIC, iv]));
      const final = cipher.final();
      callback(null, Buffer.concat([final, cipher.getAuthTag()]));
    },
  });
}

export function createDecryptStream(key: Buffer): Transform {
  let header = Buffer.alloc(0);
  let decipher: DecipherGCM | null = null;
  // Guarda sempre os últimos 16 bytes: podem ser a tag.
  let tail = Buffer.alloc(0);

  return new Transform({
    transform(chunk: Buffer, _encoding, callback: TransformCallback) {
      try {
        let data = chunk;
        if (!decipher) {
          header = Buffer.concat([header, data]);
          if (header.length < HEADER_LENGTH) return callback();
          if (!header.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)) {
            throw new BackupCryptoError("Arquivo não é um backup criptografado do horas-ufsj.");
          }
          const iv = header.subarray(BACKUP_MAGIC.length, HEADER_LENGTH);
          decipher = createDecipheriv("aes-256-gcm", key, iv);
          data = header.subarray(HEADER_LENGTH);
        }
        const buffered = Buffer.concat([tail, data]);
        if (buffered.length <= TAG_LENGTH) {
          tail = buffered;
          return callback();
        }
        tail = buffered.subarray(buffered.length - TAG_LENGTH);
        callback(null, decipher.update(buffered.subarray(0, buffered.length - TAG_LENGTH)));
      } catch (error) {
        callback(error as Error);
      }
    },
    flush(callback: TransformCallback) {
      try {
        if (!decipher || tail.length !== TAG_LENGTH) {
          throw new BackupCryptoError("Arquivo de backup incompleto.");
        }
        decipher.setAuthTag(tail);
        callback(null, decipher.final());
      } catch (error) {
        callback(
          error instanceof BackupCryptoError
            ? error
            : new BackupCryptoError("Falha ao decifrar: chave errada ou arquivo adulterado."),
        );
      }
    },
  });
}
