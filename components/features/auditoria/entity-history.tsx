"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { listEntityHistoryAction } from "@/app/actions/admin/audit";
import { useAuth } from "@/components/providers/auth-provider";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { unwrap } from "@/lib/action-result";
import { auditActionLabel } from "@/lib/audit/labels";
import type { EntityHistoryInput } from "@/lib/schemas/audit.schema";
import type { AuditEntry } from "@/lib/server/data/audit";
import { AuditDetailDialog } from "./audit-detail-dialog";
import { AuditOutcomeBadge, formatAuditDate, summarizeChanges } from "./audit-format";

/**
 * Painel "Histórico" de um registro (usuário, certificado, projeto,
 * estágio). Só aparece para quem tem a permissão de auditoria; carrega ao
 * abrir.
 */
export function EntityHistory({ entityType, entityId }: EntityHistoryInput) {
  const { user } = useAuth();
  const [open, setOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<AuditEntry | null>(null);
  const allowed = Boolean(user?.permissions?.canViewAuditLog);

  const query = useQuery({
    queryKey: ["audit-entity-history", entityType, entityId],
    queryFn: async () => unwrap(await listEntityHistoryAction({ entityType, entityId })),
    enabled: allowed && open,
  });

  if (!allowed) return null;

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border">
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium hover:bg-muted/50">
        <History className="size-4 text-muted-foreground" aria-hidden />
        Histórico
        <span className="ml-auto text-xs font-normal text-muted-foreground">{open ? "Ocultar" : "Mostrar"}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t px-4 py-3">
        {query.isPending ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : query.isError ? (
          <p className="text-sm text-muted-foreground">Não foi possível carregar o histórico. Tente novamente em instantes.</p>
        ) : query.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum evento registrado.</p>
        ) : (
          <ol className="flex flex-col divide-y">
            {query.data.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => setSelected(entry)}
                  className="flex w-full flex-col gap-0.5 py-2 text-left hover:bg-muted/40"
                >
                  <span className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{auditActionLabel(entry.action)}</span>
                    {entry.outcome !== "success" ? <AuditOutcomeBadge outcome={entry.outcome} /> : null}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatAuditDate(entry.occurredAt)} · {entry.actorLabel}
                  </span>
                  {entry.changes ? (
                    <span className="text-xs text-muted-foreground">{summarizeChanges(entry.changes)}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ol>
        )}
      </CollapsibleContent>
      <AuditDetailDialog entry={selected} onOpenChange={(next) => !next && setSelected(null)} />
    </Collapsible>
  );
}
