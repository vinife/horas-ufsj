import { audit } from "@/lib/audit/audit";
import { auditCsvHeader, auditCsvRow } from "@/lib/audit/csv";
import { db } from "@/lib/db";
import { auditFiltersSchema } from "@/lib/schemas/audit.schema";
import { runRoute } from "@/lib/server/action";
import { requireAdmin } from "@/lib/server/auth";
import { iterateAuditEvents } from "@/lib/server/data/audit";
import { parseOrThrow } from "@/lib/validators/parse";

/**
 * Exportação CSV da auditoria com os filtros da tela (stream, sem limite de
 * linhas). A própria exportação é auditada ("audit.export") antes de começar.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runRoute("GET /api/admin/audit/export", async () => {
    await requireAdmin("canViewAuditLog");
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    const filters = parseOrThrow(auditFiltersSchema, params, "Filtros inválidos.");

    await db.$transaction(async (tx) =>
      audit(tx, { action: "audit.export", metadata: { format: "csv", filters } }),
    );

    const encoder = new TextEncoder();
    const rows = iterateAuditEvents(filters);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(auditCsvHeader()));
      },
      async pull(controller) {
        const next = await rows.next();
        if (next.done) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(auditCsvRow(next.value)));
      },
      async cancel() {
        await rows.return(undefined);
      },
    });

    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(stream, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="auditoria-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
