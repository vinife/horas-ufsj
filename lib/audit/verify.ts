/**
 * Verificação da cadeia de hash da auditoria (`bun run audit:verify` e o
 * botão "Verificar integridade" em /admin/auditoria).
 *
 * Para cada registro, em ordem de `seq`:
 *   - o hash gravado bate com `audit_row_hash()` (a mesma função do trigger);
 *   - `prevHash` é o hash do registro anterior e não há buracos em `seq`.
 * O primeiro registro precisa ser o início da cadeia (prevHash = 64 zeros)
 * ou ter a âncora gravada pela última purga ("audit.purge": anchorSeq/anchorHash).
 * Aponta o PRIMEIRO registro inconsistente.
 */

export const GENESIS_HASH = "0".repeat(64);

export type ChainRow = {
  seq: bigint;
  prevHash: string;
  hash: string;
  expected: string;
};

export type ChainProblem = {
  seq: string;
  reason: "hash" | "prevHash" | "gap" | "start";
  detail: string;
};

export type VerifyResult = {
  ok: boolean;
  checked: number;
  firstSeq: string | null;
  headSeq: string | null;
  headHash: string | null;
  problem: ChainProblem | null;
};

export type ChainReader = {
  /** Até `limit` registros com seq > `afterSeq`, em ordem crescente. */
  rows(afterSeq: bigint, limit: number): Promise<ChainRow[]>;
  /** Âncora da purga que apagou até `seq` (inclusive), se existir. */
  purgeAnchor(seq: bigint): Promise<string | null>;
};

export async function verifyChain(reader: ChainReader, batchSize = 1000): Promise<VerifyResult> {
  let previous: ChainRow | null = null;
  let firstSeq: bigint | null = null;
  let checked = 0;
  let after = BigInt(0);

  const fail = (row: ChainRow, reason: ChainProblem["reason"], detail: string): VerifyResult => ({
    ok: false,
    checked,
    firstSeq: firstSeq?.toString() ?? null,
    headSeq: previous?.seq.toString() ?? null,
    headHash: previous?.hash ?? null,
    problem: { seq: row.seq.toString(), reason, detail },
  });

  for (;;) {
    const batch = await reader.rows(after, batchSize);
    if (batch.length === 0) break;
    for (const row of batch) {
      if (!previous) {
        firstSeq = row.seq;
        if (row.seq === BigInt(1)) {
          if (row.prevHash !== GENESIS_HASH) return fail(row, "start", "O primeiro registro não começa a cadeia.");
        } else {
          const anchor = await reader.purgeAnchor(row.seq - BigInt(1));
          if (anchor === null) return fail(row, "start", "Registros iniciais sumiram sem uma purga registrada.");
          if (anchor !== row.prevHash) return fail(row, "start", "O início não bate com a âncora da última purga.");
        }
      } else {
        if (row.seq !== previous.seq + BigInt(1)) {
          return fail(row, "gap", `Falta(m) registro(s) entre ${previous.seq} e ${row.seq}.`);
        }
        if (row.prevHash !== previous.hash) return fail(row, "prevHash", "Não aponta para o registro anterior.");
      }
      if (row.hash !== row.expected) return fail(row, "hash", "O conteúdo não bate com o hash gravado.");
      previous = row;
      checked += 1;
    }
    after = batch[batch.length - 1].seq;
  }

  return {
    ok: true,
    checked,
    firstSeq: firstSeq?.toString() ?? null,
    headSeq: previous?.seq.toString() ?? null,
    headHash: previous?.hash ?? null,
    problem: null,
  };
}

type RawQuery = <T>(strings: TemplateStringsArray, ...values: unknown[]) => Promise<T>;

/** Leitor sobre o Prisma (`db.$queryRaw`). */
export function prismaChainReader(client: { $queryRaw: RawQuery }): ChainReader {
  return {
    rows: (afterSeq, limit) =>
      client.$queryRaw<ChainRow[]>`
        SELECT a."seq", a."prevHash", a."hash", audit_row_hash(a) AS "expected"
        FROM "AuditLog" a
        WHERE a."seq" > ${afterSeq}
        ORDER BY a."seq"
        LIMIT ${limit}`,
    purgeAnchor: async (seq) => {
      const rows = await client.$queryRaw<{ anchor: string }[]>`
        SELECT "metadata"->>'anchorHash' AS "anchor"
        FROM "AuditLog"
        WHERE "action" = 'audit.purge' AND ("metadata"->>'anchorSeq')::bigint = ${seq}
        ORDER BY "seq" DESC
        LIMIT 1`;
      return rows[0]?.anchor ?? null;
    },
  };
}
