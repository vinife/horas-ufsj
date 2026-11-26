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
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-base font-semibold text-foreground">
            Horas aprovadas
          </h2>
          {loading ? (
            <Skeleton className="h-4 w-48" />
          ) : (
            <p className="text-xs text-muted-foreground">
              {remaining > 0
                ? `${remaining === 1 ? "Falta 1 hora" : `Faltam ${remaining} horas`} para o limite`
                : "Limite atingido"}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {loading ? (
            <Skeleton className="h-5 w-16" />
          ) : (
            <p className="text-sm tabular-nums text-muted-foreground">
              <span className="text-base font-semibold text-foreground">
                {approved}
              </span>
              /{limit}h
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
    </div>
  );
}
