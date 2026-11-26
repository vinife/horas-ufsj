"use client";

import { useQuery } from "@tanstack/react-query";
import { getHourLimitsAction } from "@/app/actions/hour-limits";
import { unwrap } from "@/lib/action-result";
import { hoursSetting, typeCapsOf } from "@/lib/settings/definitions/hours";
import type { HourLimits } from "@/lib/types/hour-limits";

export const HOUR_LIMITS_QUERY_KEY = ["hour-limits"] as const;

function defaultLimits(): HourLimits {
  const hours = hoursSetting.defaults();
  return {
    complementar: hours.complementarLimit,
    extensao: hours.extensaoLimit,
    estagio: hours.types.ESTAGIO_NAO_OBRIGATORIO_TRAINEE.totalCap,
    typeCaps: typeCapsOf(hours),
  };
}

const DEFAULT_LIMITS = defaultLimits();

/** Limites em vigor; enquanto carrega, usa os padrões do regulamento. */
export function useHourLimits(): HourLimits {
  const { data } = useQuery({
    queryKey: HOUR_LIMITS_QUERY_KEY,
    queryFn: async () => unwrap(await getHourLimitsAction()),
    staleTime: 5 * 60_000,
  });
  return data ?? DEFAULT_LIMITS;
}
