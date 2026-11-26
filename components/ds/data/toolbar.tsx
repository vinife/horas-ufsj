import * as React from "react";
import { cn } from "@/lib/utils";

type ToolbarProps = {
  /** Busca e controles principais (esquerda). */
  start?: React.ReactNode;
  /** Filtros e ações secundárias (direita). */
  end?: React.ReactNode;
  className?: string;
};

/** Barra acima de uma tabela: busca à esquerda, filtros à direita. */
export function Toolbar({ start, end, className }: ToolbarProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      {start ? (
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-sm">
          {start}
        </div>
      ) : null}
      {end ? (
        <div className="flex min-w-0 items-center gap-2">{end}</div>
      ) : null}
    </div>
  );
}
