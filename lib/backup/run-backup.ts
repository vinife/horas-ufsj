import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import type { BackupConfig } from "./config";
import { createEncryptStream } from "./crypto-stream";
import { libpqUrl } from "./database-url";
import { listDriveBackups, removeDriveBackup, uploadBackupToDrive } from "./drive";
import { applyRetention, backupFileName, parseBackupFileName } from "./retention";
import type { BackupDriveState } from "./status";

export type BackupResult = {
  file: string;
  size: number;
  sha256: string;
  encrypted: boolean;
  durationMs: number;
  drive: BackupDriveState;
  driveError: string | null;
  removedLocal: string[];
  removedDrive: string[];
};

/** Remove credenciais de mensagens de erro (URLs de conexão, senhas). */
export function scrubSecrets(message: string) {
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "postgresql://***")
    .replace(/password=\S+/gi, "password=***")
    .slice(0, 500);
}

/**
 * Roda um comando sem shell. Guarda só o começo do stderr e conta as linhas
 * do stdout que não são comentário (ex.: entradas do `pg_restore --list`).
 */
export function runCommand(command: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  return new Promise<{ code: number; stderr: string; stdoutLines: number }>((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let stdoutLines = 0;
    let partial = "";
    child.stdout.on("data", (chunk: Buffer) => {
      const lines = (partial + chunk.toString()).split("\n");
      partial = lines.pop() ?? "";
      stdoutLines += lines.filter((line) => line.trim() && !line.startsWith(";")).length;
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 4000) stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (partial.trim() && !partial.startsWith(";")) stdoutLines += 1;
      resolve({ code: code ?? 1, stderr, stdoutLines });
    });
  });
}

async function mustRun(command: string, args: string[], what: string) {
  const { code, stderr } = await runCommand(command, args);
  if (code !== 0) throw new Error(`${what} falhou (código ${code}): ${scrubSecrets(stderr.trim())}`);
}

async function sha256File(filePath: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest("hex");
}

async function pruneLocal(dir: string, config: BackupConfig) {
  const names = await readdir(dir);
  const entries = names.flatMap((name) => {
    const createdAt = parseBackupFileName(name);
    return createdAt ? [{ name, createdAt }] : [];
  });
  const { remove } = applyRetention(entries, config.retention);
  for (const entry of remove) await rm(path.join(dir, entry.name), { force: true });
  return remove.map((entry) => entry.name);
}

async function syncDrive(config: BackupConfig, filePath: string, name: string) {
  if (!config.driveFolderId) return { drive: "desativado" as const, driveError: null, removedDrive: [] };
  if (!config.key) {
    return {
      drive: "desativado" as const,
      driveError: "Sem BACKUP_ENCRYPTION_KEY: o backup não vai para o Drive sem criptografia.",
      removedDrive: [],
    };
  }
  try {
    await uploadBackupToDrive(config.driveFolderId, filePath, name);
    const { remove } = applyRetention(await listDriveBackups(config.driveFolderId), config.retention);
    for (const entry of remove) await removeDriveBackup(entry.id);
    return { drive: "ok" as const, driveError: null, removedDrive: remove.map((entry) => entry.name) };
  } catch (error) {
    return {
      drive: "erro" as const,
      driveError: scrubSecrets(error instanceof Error ? error.message : String(error)),
      removedDrive: [],
    };
  }
}

/**
 * Um backup completo:
 *   1. pg_dump -Fc (formato custom, já comprimido);
 *   2. pg_restore --list (o arquivo é legível?);
 *   3. criptografa (se houver chave) → <dir>/horas-<UTC>.dump[.enc], modo 600;
 *   4. retenção na pasta local;
 *   5. cópia + retenção no Shared Drive (só criptografado).
 * Falha no Drive não invalida o backup local (fica registrada no status).
 */
export async function runBackup(databaseUrl: string, config: BackupConfig, now = new Date()): Promise<BackupResult> {
  const started = Date.now();
  const tmpDir = path.join(config.dir, ".tmp");
  await mkdir(tmpDir, { recursive: true, mode: 0o700 });

  const encrypted = config.key !== null;
  const name = backupFileName(now, encrypted);
  const tmpDump = path.join(tmpDir, `${name}.partial`);
  const finalPath = path.join(config.dir, name);

  try {
    await mustRun(
      "pg_dump",
      ["--format=custom", "--no-owner", "--no-privileges", `--dbname=${libpqUrl(databaseUrl)}`, `--file=${tmpDump}`],
      "pg_dump",
    );
    await mustRun("pg_restore", ["--list", tmpDump], "Conferência do dump (pg_restore --list)");

    if (config.key) {
      const tmpEnc = `${tmpDump}.enc`;
      await pipeline(createReadStream(tmpDump), createEncryptStream(config.key), createWriteStream(tmpEnc, { mode: 0o600 }));
      await rename(tmpEnc, finalPath);
    } else {
      await rename(tmpDump, finalPath);
    }
    await chmod(finalPath, 0o600);
  } finally {
    await rm(tmpDump, { force: true });
    await rm(`${tmpDump}.enc`, { force: true });
  }

  const [{ size }, sha256] = await Promise.all([stat(finalPath), sha256File(finalPath)]);
  const removedLocal = await pruneLocal(config.dir, config);
  const drive = await syncDrive(config, finalPath, name);

  return {
    file: name,
    size,
    sha256,
    encrypted,
    durationMs: Date.now() - started,
    ...drive,
    removedLocal,
  };
}
