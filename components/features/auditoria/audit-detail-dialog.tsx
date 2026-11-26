"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AUDIT_ACTOR_TYPE_LABELS, auditActionLabel, auditEntityLabel, formatAuditValue } from "@/lib/audit/labels";
import type { AuditEntry } from "@/lib/server/data/audit";
import { AuditChangesTable, AuditOutcomeBadge, formatAuditDate } from "./audit-format";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-xs text-muted-foreground sm:pt-0.5">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

export function AuditDetailDialog({ entry, onOpenChange }: { entry: AuditEntry | null; onOpenChange: (open: boolean) => void }) {
  const metadata = Object.entries(entry?.metadata ?? {});
  return (
    <Dialog open={entry !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        {entry ? (
          <>
            <DialogHeader>
              <DialogTitle>{auditActionLabel(entry.action)}</DialogTitle>
              <DialogDescription>
                {formatAuditDate(entry.occurredAt)} · registro nº {entry.seq}
              </DialogDescription>
            </DialogHeader>

            <dl className="flex flex-col gap-3">
              <Row label="Resultado">
                <AuditOutcomeBadge outcome={entry.outcome} />
              </Row>
              <Row label="Quem">
                {entry.actorLabel}{" "}
                <span className="text-muted-foreground">({AUDIT_ACTOR_TYPE_LABELS[entry.actorType]})</span>
                {entry.actorId ? <span className="block font-mono text-xs text-muted-foreground">{entry.actorId}</span> : null}
              </Row>
              <Row label="Registro">
                {auditEntityLabel(entry.entityType)}
                {entry.entityId ? <span className="block font-mono text-xs text-muted-foreground">{entry.entityId}</span> : null}
              </Row>
              <Row label="Ação (código)">
                <span className="font-mono text-xs">{entry.action}</span>
              </Row>
            </dl>

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Alterações</h3>
              <AuditChangesTable changes={entry.changes} />
            </section>

            {metadata.length > 0 ? (
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-medium">Detalhes</h3>
                <dl className="flex flex-col gap-2 rounded-lg border p-3">
                  {metadata.map(([key, value]) => (
                    <Row key={key} label={key}>
                      <span className={typeof value === "object" && value !== null ? "font-mono text-xs" : undefined}>
                        {formatAuditValue(value)}
                      </span>
                    </Row>
                  ))}
                </dl>
              </section>
            ) : null}

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Origem</h3>
              <dl className="flex flex-col gap-2 rounded-lg border p-3">
                <Row label="IP">{entry.ip ?? "—"}</Row>
                <Row label="Navegador">{entry.userAgent ?? "—"}</Row>
                <Row label="Id da requisição">
                  <span className="font-mono text-xs">{entry.requestId ?? "—"}</span>
                </Row>
                <Row label="Hash">
                  <span className="font-mono text-xs">{entry.hash}</span>
                </Row>
              </dl>
            </section>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
