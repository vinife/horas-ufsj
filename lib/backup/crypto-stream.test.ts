import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { BACKUP_MAGIC, createDecryptStream, createEncryptStream, parseBackupKey } from "./crypto-stream";

async function run(input: Buffer, transform: NodeJS.ReadWriteStream, chunkSize = 7) {
  const chunks: Buffer[] = [];
  const parts: Buffer[] = [];
  for (let i = 0; i < input.length; i += chunkSize) parts.push(input.subarray(i, i + chunkSize));
  await pipeline(
    Readable.from(parts),
    transform,
    new Writable({
      write(chunk, _enc, cb) {
        chunks.push(Buffer.from(chunk));
        cb();
      },
    }),
  );
  return Buffer.concat(chunks);
}

describe("criptografia dos backups", () => {
  const key = randomBytes(32);

  test("ida e volta, com pedaços de vários tamanhos", async () => {
    for (const size of [0, 1, 15, 16, 17, 1000, 70_000]) {
      const plain = randomBytes(size);
      const encrypted = await run(plain, createEncryptStream(key), 1024);
      expect(encrypted.subarray(0, 4).equals(BACKUP_MAGIC)).toBe(true);
      expect(encrypted.length).toBe(size + 4 + 12 + 16);
      const decrypted = await run(encrypted, createDecryptStream(key), 13);
      expect(decrypted.equals(plain)).toBe(true);
    }
  });

  test("adulteração é detectada", async () => {
    const encrypted = await run(Buffer.from("dados do banco"), createEncryptStream(key));
    encrypted[20] ^= 0xff;
    await expect(run(encrypted, createDecryptStream(key))).rejects.toThrow(/chave errada ou arquivo adulterado/);
  });

  test("chave errada é detectada", async () => {
    const encrypted = await run(Buffer.from("dados do banco"), createEncryptStream(key));
    await expect(run(encrypted, createDecryptStream(randomBytes(32)))).rejects.toThrow(/chave errada/);
  });

  test("arquivo truncado ou de outro formato", async () => {
    const encrypted = await run(Buffer.from("dados"), createEncryptStream(key));
    await expect(run(encrypted.subarray(0, 20), createDecryptStream(key))).rejects.toThrow();
    await expect(run(Buffer.from("PGDMP-qualquer-coisa-aqui"), createDecryptStream(key))).rejects.toThrow(/não é um backup/);
  });

  test("valida o tamanho da chave", () => {
    expect(parseBackupKey(undefined)).toBeNull();
    expect(parseBackupKey("  ")).toBeNull();
    expect(() => parseBackupKey(Buffer.alloc(16).toString("base64"))).toThrow(/32 bytes/);
    expect(parseBackupKey(key.toString("base64"))?.equals(key)).toBe(true);
  });
});
