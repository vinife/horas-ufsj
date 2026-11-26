import type { ComplementarHourType } from "@prisma/client";

/** Limites de horas em vigor (Configurações → Horas), como chegam ao navegador. */
export type HourLimits = {
  complementar: number;
  extensao: number;
  /** Limite de estágio que conta nas complementares (null = sem limite) */
  estagio: number | null;
  typeCaps: Record<ComplementarHourType, number | null>;
};
