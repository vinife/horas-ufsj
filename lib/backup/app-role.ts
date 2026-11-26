import type { Client } from "pg";

/**
 * Papel de banco da aplicação (`horas_app`): cria/atualiza e aplica as
 * permissões. Usado por scripts/db-provision.ts (a cada deploy) e pela
 * restauração de backup (que recria as tabelas e perde os GRANTs).
 *
 * O papel:
 *   - não é superusuário, não cria bancos/papéis e não é dono de nada
 *     (por isso não consegue desligar triggers nem alterar tabelas);
 *   - tem SELECT/INSERT/UPDATE/DELETE nas tabelas de negócio;
 *   - em "AuditLog" só SELECT e INSERT (o trigger também bloqueia UPDATE,
 *     DELETE e TRUNCATE; a purga por retenção é só via audit_purge()).
 */
export const AUDIT_TABLE = "AuditLog";

export async function provisionAppRole(client: Client, role: string, password: string) {
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error(`Nome de papel inválido: ${role}`);
  const ident = client.escapeIdentifier(role);
  const { rows } = await client.query<{ db: string; owner: string }>(
    "SELECT current_database() AS db, current_user AS owner",
  );
  const { db, owner } = rows[0];
  if (owner === role) throw new Error("Rode este script com o dono do banco, não com o papel da aplicação.");

  const exists = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
  const verb = exists.rowCount ? "ALTER" : "CREATE";
  await client.query(
    `${verb} ROLE ${ident} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${client.escapeLiteral(password)}`,
  );

  const tables = await client.query<{ name: string }>(
    "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'",
  );
  const hasAudit = tables.rows.some((t) => t.name === AUDIT_TABLE);

  await client.query("BEGIN");
  try {
    await client.query(`GRANT CONNECT ON DATABASE ${client.escapeIdentifier(db)} TO ${ident}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${ident}`);
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${ident}`);
    await client.query(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${ident}`);
    // Histórico de migrations: só leitura (o pg_dump do backup precisa ler).
    await client.query(`REVOKE INSERT, UPDATE, DELETE ON "_prisma_migrations" FROM ${ident}`);
    if (hasAudit) {
      await client.query(`REVOKE UPDATE, DELETE, TRUNCATE ON "${AUDIT_TABLE}" FROM ${ident}`);
      await client.query(`GRANT EXECUTE ON FUNCTION audit_purge(timestamptz) TO ${ident}`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  return { role, database: db, owner, tables: tables.rowCount ?? 0, auditLocked: hasAudit };
}

