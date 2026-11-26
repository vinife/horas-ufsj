import type { ComplementarHourType } from "@prisma/client";
import { z } from "zod";
import {
  COMPLEMENTAR_HOUR_TYPE_CAPS,
  COMPLEMENTAR_HOUR_TYPE_COUNTING,
  COMPLEMENTAR_HOUR_TYPE_LABELS,
} from "@/lib/constants/complementar-hour-types";
import type { SettingDefinition } from "../types";

/**
 * Limites de horas. Também lida pelo worker-ia (raw SQL em
 * worker-ia/src/database.py → `load_hour_rules`): mudar os nomes dos campos
 * exige ajustar o worker no mesmo commit.
 */

export const HOUR_TYPES = Object.keys(COMPLEMENTAR_HOUR_TYPE_LABELS) as ComplementarHourType[];

const hours = (label: string) =>
  z
    .number({ error: `Informe ${label}.` })
    .int("Use um número inteiro de horas.")
    .min(1, "Use pelo menos 1 hora.")
    .max(5000, "Valor muito alto.");

const optionalHours = hours("as horas").nullable();

const hourTypeSchema = z.object({
  /** Limite total do tipo no curso (null = sem limite) */
  totalCap: optionalHours,
  /** Horas fixas por unidade (null = usa a carga do documento) */
  hoursPerUnit: optionalHours,
  /** Unidade contada (ex.: semestre), quando há horas por unidade */
  unit: z.string().trim().max(60),
  /** Máximo aproveitável de um único certificado (null = sem limite) */
  perCertificateCap: optionalHours,
});

export const hoursSettingSchema = z.object({
  complementarLimit: hours("o total de horas complementares"),
  extensaoLimit: hours("o total de horas de extensão"),
  types: z.object(
    Object.fromEntries(HOUR_TYPES.map((type) => [type, hourTypeSchema])) as Record<
      ComplementarHourType,
      typeof hourTypeSchema
    >,
  ),
});

export type HourTypeSetting = z.infer<typeof hourTypeSchema>;
export type HoursSetting = {
  complementarLimit: number;
  extensaoLimit: number;
  types: Record<ComplementarHourType, HourTypeSetting>;
};

export const hoursSetting: SettingDefinition<HoursSetting> = {
  key: "hours",
  label: "Horas",
  schema: hoursSettingSchema as z.ZodType<HoursSetting>,
  secretFields: [],
  defaults: () => ({
    complementarLimit: 270,
    extensaoLimit: 330,
    types: Object.fromEntries(
      HOUR_TYPES.map((type) => [
        type,
        {
          totalCap: COMPLEMENTAR_HOUR_TYPE_CAPS[type],
          hoursPerUnit: COMPLEMENTAR_HOUR_TYPE_COUNTING[type].hoursPerUnit,
          unit: COMPLEMENTAR_HOUR_TYPE_COUNTING[type].unit ?? "",
          perCertificateCap: COMPLEMENTAR_HOUR_TYPE_COUNTING[type].perCertificateCap,
        },
      ]),
    ) as Record<ComplementarHourType, HourTypeSetting>,
  }),
};

/** Limite de estágio que conta nas complementares (o do tipo estágio/trainee). */
export function estagioCapOf(setting: HoursSetting) {
  return setting.types.ESTAGIO_NAO_OBRIGATORIO_TRAINEE.totalCap ?? Number.POSITIVE_INFINITY;
}

/** Limites totais por tipo, no formato do antigo COMPLEMENTAR_HOUR_TYPE_CAPS. */
export function typeCapsOf(setting: HoursSetting): Record<ComplementarHourType, number | null> {
  return Object.fromEntries(
    HOUR_TYPES.map((type) => [type, setting.types[type].totalCap]),
  ) as Record<ComplementarHourType, number | null>;
}
