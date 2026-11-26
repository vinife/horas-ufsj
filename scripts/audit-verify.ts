/**
 * Confere a cadeia de hash da auditoria e aponta o primeiro registro
 * inconsistente. Sai com código 1 se houver problema.
 *
 *   bun run audit:verify
 *   docker compose exec backup bun --conditions=react-server dist/scripts/audit-verify.js
 */
import { db } from "@/lib/db";
import { prismaChainReader, verifyChain } from "@/lib/audit/verify";

const result = await verifyChain(prismaChainReader(db));
await db.$disconnect();

if (result.ok) {
  console.log(
    result.checked === 0
      ? "Auditoria vazia: nada a conferir."
      : `Cadeia íntegra: ${result.checked} ${result.checked === 1 ? "registro" : "registros"} (seq ${result.firstSeq} a ${result.headSeq}).\nÚltimo hash: ${result.headHash}`,
  );
} else {
  console.error(
    `Cadeia QUEBRADA no registro seq ${result.problem?.seq}: ${result.problem?.detail}\n` +
      `${result.checked} ${result.checked === 1 ? "registro conferido" : "registros conferidos"} antes do problema.`,
  );
  process.exit(1);
}
