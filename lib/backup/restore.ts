import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Client } from "pg";
import { provisionAppRole } from "./app-role";
import { createDecryptStream } from "./crypto-stream";
import { databaseName, libpqUrl, withDatabase } from "./database-url";
import { runCommand, scrubSecrets } from "./run-backup";

export type RestoreOptions = {
  /** Conexão do DONO do banco (POSTGRES_USER). */
  ownerUrl: string;
  file: string;
  backupDir: string;
  key: Buffer | null;
  /** Restaura num banco à parte (criado se não existir) em vez do principal. */
  targetDb?: string;
  /** Sem `yes`, só confere o arquivo e mostra o que faria. */
  yes: boolean;
  appRole?: { name: string; password: string };
};

export type RestoreResult = {
  file: string;
  database: string;
  dryRun: boolean;
  entries: number;
};

function resolveFile(file: string, backupDir: string) {
  if (existsSync(file)) return path.resolve(file);
  const inDir = path.join(backupDir, path.basename(file));
  if (existsSync(inDir)) return inDir;
  throw new Error(`Arquivo de backup não encontrado: ${file}`);
}

async function ensureDatabase(ownerUrl: string, database: string) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(database)) throw new Error(`Nome de banco inválido: ${database}`);
  const client = new Client({ connectionString: withDatabase(ownerUrl, "postgres") });
  await client.connect();
  try {
    const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
    if (!exists.rowCount) await client.query(`CREATE DATABASE ${client.escapeIdentifier(database)}`);
  } finally {
    await client.end();
  }
}

/**
 * Restaura um backup (criptografado ou não):
 *   1. decifra num arquivo temporário (a autenticação GCM só vale no fim);
 *   2. pg_restore --list (arquivo legível);
 *   3. pg_restore --clean --if-exists --no-owner --no-privileges
 *      --disable-triggers --single-transaction (tudo ou nada; os triggers da
 *      auditoria ficam desligados só durante a carga, para os registros
 *      voltarem exatamente como estavam — inclusive os hashes);
 *   4. no banco principal, reaplica as permissões do horas_app.
 */
export async function restoreBackup(options: RestoreOptions): Promise<RestoreResult> {
  const source = resolveFile(options.file, options.backupDir);
  const workDir = await mkdtemp(path.join(tmpdir(), "horas-restore-"));
  const dump = path.join(workDir, "restore.dump");
  try {
    if (source.endsWith(".enc")) {
      if (!options.key) throw new Error("Backup criptografado: defina BACKUP_ENCRYPTION_KEY.");
      await pipeline(createReadStream(source), createDecryptStream(options.key), createWriteStream(dump, { mode: 0o600 }));
    } else {
      await pipeline(createReadStream(source), createWriteStream(dump, { mode: 0o600 }));
    }

    const list = await runCommand("pg_restore", ["--list", dump]);
    if (list.code !== 0) throw new Error(`Arquivo ilegível: ${scrubSecrets(list.stderr.trim())}`);
    const entries = list.stdoutLines;

    const database = options.targetDb ?? databaseName(libpqUrl(options.ownerUrl));
    const result: RestoreResult = { file: path.basename(source), database, dryRun: !options.yes, entries };
    if (!options.yes) return result;

    if (options.targetDb) await ensureDatabase(options.ownerUrl, options.targetDb);
    const url = options.targetDb ? withDatabase(options.ownerUrl, options.targetDb) : libpqUrl(options.ownerUrl);

    const restored = await runCommand("pg_restore", [
      "--clean",
      "--if-exists",
      "--no-owner",
      "--no-privileges",
      "--disable-triggers",
      "--single-transaction",
      "--exit-on-error",
      `--dbname=${url}`,
      dump,
    ]);
    if (restored.code !== 0) throw new Error(`pg_restore falhou: ${scrubSecrets(restored.stderr.trim())}`);

    if (!options.targetDb && options.appRole) {
      const client = new Client({ connectionString: url });
      await client.connect();
      try {
        await provisionAppRole(client, options.appRole.name, options.appRole.password);
      } finally {
        await client.end();
      }
    }
    return result;
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
