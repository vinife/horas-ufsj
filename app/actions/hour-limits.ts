"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireSession } from "@/lib/server/auth";
import { typeCapsOf } from "@/lib/settings/definitions/hours";
import { getSetting } from "@/lib/settings/server";
import type { HourLimits } from "@/lib/types/hour-limits";

/** Limites de horas para as telas de aluno e admin (textos e medidores). */
export async function getHourLimitsAction(): Promise<ActionResult<HourLimits>> {
  return runAction("getHourLimitsAction", async () => {
    await requireSession();
    const hours = await getSetting("hours");
    return {
      complementar: hours.complementarLimit,
      extensao: hours.extensaoLimit,
      estagio: hours.types.ESTAGIO_NAO_OBRIGATORIO_TRAINEE.totalCap,
      typeCaps: typeCapsOf(hours),
    };
  });
}
