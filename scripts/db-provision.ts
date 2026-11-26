/**
 * Cria/atualiza o papel de banco da aplicação (`horas_app`) e aplica as
 * permissões. Idempotente: roda no serviço `migrate` logo depois do
 * `prisma migrate deploy`, a cada deploy.
 *
 *   DATABASE_URL     conexão do DONO do banco (POSTGRES_USER)
 *   APP_DB_USER      nome do papel (padrão horas_app)
 *   APP_DB_PASSWORD  senha do papel (obrigatória)
 *
 * Permissões aplicadas: veja lib/backup/app-role.ts.
 *
 * Uso: bun scripts/db-provision.ts
 */
import { Client } from "pg";
import { provisionAppRole } from "@/lib/backup/app-role";
import { libpqUrl } from "@/lib/backup/database-url";

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  const password = process.env.APP_DB_PASSWORD;
  const role = process.env.APP_DB_USER || "horas_app";
  if (!url) throw new Error("DATABASE_URL (dono do banco) não definida.");
  if (!password) throw new Error("APP_DB_PASSWORD não definida.");

  const client = new Client({ connectionString: libpqUrl(url) });
  await client.connect();
  try {
    const result = await provisionAppRole(client, role, password);
    console.log(
      JSON.stringify({ level: "info", service: "db-provision", msg: "Papel da aplicação atualizado", ...result }),
    );
  } finally {
    await client.end();
  }
}
