"use client";

import { Badge } from "@/components/ui/badge";
import { AUDIT_OUTCOME_LABELS, auditFieldLabel, formatAuditValue } from "@/lib/audit/labels";
import type { AuditEntry } from "@/lib/server/data/audit";

export const auditDateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: "America/Sao_Paulo",
});

export function formatAuditDate(value: string) {
  return auditDateTime.format(new Date(value));
}

const OUTCOME_VARIANTS = { success: "approved", denied: "pending", error: "denied" } as const;

export function AuditOutcomeBadge({ outcome }: { outcome: AuditEntry["outcome"] }) {
  return <Badge variant={OUTCOME_VARIANTS[outcome]}>{AUDIT_OUTCOME_LABELS[outcome]}</Badge>;
}

/** Tabela "campo: antes → depois" das alterações de um evento. */
export function AuditChangesTable({ changes }: { changes: AuditEntry["changes"] }) {
  const entries = Object.entries(changes ?? {});
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">Sem alteração de campos.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Campo</th>
            <th className="px-3 py-2 font-medium">Antes</th>
            <th className="px-3 py-2 font-medium">Depois</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {entries.map(([field, change]) => (
            <tr key={field} className="align-top">
              <td className="px-3 py-2 font-medium">{auditFieldLabel(field)}</td>
              <td className="max-w-xs break-words px-3 py-2 text-muted-foreground line-through decoration-muted-foreground/40">
                {formatAuditValue(change?.before)}
              </td>
              <td className="max-w-xs break-words px-3 py-2">{formatAuditValue(change?.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Resumo de uma linha das alterações (lista do histórico). */
export function summarizeChanges(changes: AuditEntry["changes"], max = 3) {
  const entries = Object.entries(changes ?? {});
  const parts = entries
    .slice(0, max)
    .map(([field, change]) => `${auditFieldLabel(field)}: ${formatAuditValue(change?.before)} → ${formatAuditValue(change?.after)}`);
  if (entries.length > max) parts.push(`mais ${entries.length - max}`);
  return parts.join(" · ");
}
