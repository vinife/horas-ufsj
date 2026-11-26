/**
 * `DATABASE_URL` sem os parâmetros exclusivos do Prisma (`?schema=...`), que
 * o libpq (pg_dump/pg_restore) e o driver `pg` rejeitam.
 */
const PRISMA_ONLY_PARAMS = ["schema", "connection_limit", "pool_timeout", "pgbouncer", "statement_cache_size"];

export function libpqUrl(url: string) {
  const parsed = new URL(url);
  for (const param of PRISMA_ONLY_PARAMS) parsed.searchParams.delete(param);
  return parsed.toString();
}

/** Mesma URL apontando para outro banco (restauração de teste). */
export function withDatabase(url: string, database: string) {
  const parsed = new URL(libpqUrl(url));
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

/** Nome do banco de uma URL. */
export function databaseName(url: string) {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
}
