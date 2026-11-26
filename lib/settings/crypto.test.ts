import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import {
  decryptSecret,
  encryptSecret,
  isEncrypted,
  parseEncryptionKey,
  SettingsCryptoError,
} from "./crypto";

const key = randomBytes(32);

describe("crypto das configurações", () => {
  test("ida e volta, com IV diferente a cada vez", () => {
    const a = encryptSecret("senha-123", key);
    const b = encryptSecret("senha-123", key);
    expect(a).not.toBe(b);
    expect(isEncrypted(a)).toBe(true);
    expect(a).not.toContain("senha-123");
    expect(decryptSecret(a, key)).toBe("senha-123");
  });

  test("valor adulterado é detectado", () => {
    const parts = encryptSecret("senha", key).split(":");
    const cipher = Buffer.from(parts[3], "base64");
    cipher[0] ^= 1;
    parts[3] = cipher.toString("base64");
    expect(() => decryptSecret(parts.join(":"), key)).toThrow(SettingsCryptoError);
  });

  test("chave errada não decifra", () => {
    const stored = encryptSecret("senha", key);
    expect(() => decryptSecret(stored, randomBytes(32))).toThrow(SettingsCryptoError);
  });

  test("sem chave não criptografa", () => {
    expect(() => encryptSecret("x", null)).toThrow(SettingsCryptoError);
  });

  test("a chave precisa ter 32 bytes em base64", () => {
    expect(parseEncryptionKey(key.toString("base64"))).toEqual(key);
    expect(parseEncryptionKey("curta")).toBeNull();
    expect(parseEncryptionKey(undefined)).toBeNull();
  });
});
