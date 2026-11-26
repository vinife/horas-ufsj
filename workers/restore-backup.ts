/**
 * Restaura um backup do Postgres. Rode pelo serviço `restore` (usa o dono do
 * banco e a imagem com pg_restore):
 *
 *   docker compose run --rm restore <arquivo> [--target-db <banco>] [--yes]
 *
 *   <arquivo>          nome em ./backups (ex.: horas-20261126T060000Z.dump.enc)
 *                      ou caminho dentro do container
 *   --target-db <nome> restaura num banco à parte (criado se não existir),
 *                      para conferir antes de mexer no principal
 *   --yes              executa (sem ele, só confere o arquivo e mostra o plano)
 *
 * Restaurar o banco principal SUBSTITUI todos os dados: pare web e workers
 * antes (docker compose stop web worker mail-worker backup).
 */
import { loadBackupConfig } from "@/lib/backup/config";
import { auditStandalone } from "@/lib/audit/audit";
import { restoreBackup } from "@/lib/backup/restore";
import { db } from "@/lib/db";

function parseArgs(argv: string[]) {
  const args = { file: "", targetDb: undefined as string | undefined, yes: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--yes") args.yes = true;
    else if (arg === "--target-db") args.targetDb = argv[++i];
    else if (!args.file) args.file = arg;
    else throw new Error(`Argumento inesperado: ${arg}`);
  }
  if (!args.file) throw new Error("Informe o arquivo de backup.");
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const ownerUrl = process.env.DATABASE_URL;
  if (!ownerUrl) throw new Error("DATABASE_URL (dono do banco) não definida.");
  const config = loadBackupConfig();
  const password = process.env.APP_DB_PASSWORD;

  const result = await restoreBackup({
    ownerUrl,
    file: args.file,
    backupDir: config.dir,
    key: config.key,
    targetDb: args.targetDb,
    yes: args.yes,
    appRole: password ? { name: process.env.APP_DB_USER || "horas_app", password } : undefined,
  });

  if (result.dryRun) {
    console.log(
      `Arquivo ${result.file} conferido (${result.entries} itens). Restauraria no banco "${result.database}".\n` +
        "Nada foi alterado. Rode de novo com --yes para restaurar.",
    );
  } else {
    console.log(`Backup ${result.file} restaurado no banco "${result.database}" (${result.entries} itens).`);
    // Registrado no banco principal (que, se foi o restaurado, já tem os dados do backup).
    await auditStandalone({
      action: "backup.restore",
      entityType: "Backup",
      entityId: result.file,
      actor: { type: "system", label: process.env.RESTORE_OPERATOR?.trim() || "restore (linha de comando)" },
      metadata: { database: result.database, entries: result.entries, targetDb: args.targetDb ?? null },
    });
  }
  await db.$disconnect();
}

main().catch((error) => {
  console.error(`Restauração falhou: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
