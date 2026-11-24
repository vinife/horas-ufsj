import * as React from "react";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";

type HoursMeterSummaryProps = {
  approved: number;
  limit: number;
  loading?: boolean;
  /** Conteúdo à direita do total (ex.: seta do Collapsible). */
  trailing?: React.ReactNode;
};

/** Total de horas aprovadas em relação ao limite: textos + barra. */
export function HoursMeterSummary({
  approved,
  limit,
  loading = false,
  trailing,
}: HoursMeterSummaryProps) {
  const remaining = Math.max(limit - approved, 0);
  const value = limit > 0 ? Math.min((approved / limit) * 100, 100) : 0;

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">Horas aprovadas</p>
          {loading ? (
            <Skeleton className="mt-1 h-3 w-48" />
          ) : (
            <p className="text-xs text-muted-foreground">
              {remaining > 0
                ? `Faltam ${remaining} horas para atingir o limite`
                : "Limite atingido"}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {loading ? (
            <Skeleton className="h-4 w-14" />
          ) : (
            <p className="text-sm font-semibold tabular-nums text-foreground">
              {approved}/{limit}
            </p>
          )}
          {trailing}
        </div>
      </div>
      {loading ? (
        <Skeleton className="h-2 w-full rounded-full" />
      ) : (
        <Progress
          value={value}
          className="h-2"
          aria-label={`${approved} de ${limit} horas aprovadas`}
        />
      )}
    </>
  );
}
