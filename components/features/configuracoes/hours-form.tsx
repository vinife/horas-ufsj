"use client";

import { Input } from "@/components/ui/input";
import { COMPLEMENTAR_HOUR_TYPE_LABELS } from "@/lib/constants/complementar-hour-types";
import { HOUR_TYPES } from "@/lib/settings/definitions/hours";
import { cn } from "@/lib/utils";
import { LoadError, SaveBar, SettingsCard, SettingsSkeleton, TextField } from "./form-parts";
import { useSettingForm } from "./use-setting-form";

/** Campo numérico opcional: vazio = sem limite (null). */
const optionalNumber = {
  setValueAs: (value: unknown) =>
    value === "" || value === null || value === undefined ? null : Number(value),
};

const COLUMNS = [
  { field: "totalCap", label: "Limite total (h)", placeholder: "Sem limite" },
  { field: "hoursPerUnit", label: "Horas por unidade", placeholder: "Do documento" },
  { field: "unit", label: "Unidade", placeholder: "—" },
  { field: "perCertificateCap", label: "Máx. por certificado (h)", placeholder: "Sem limite" },
] as const;

export function HoursForm() {
  const settings = useSettingForm("hours");
  const { form } = settings;

  if (settings.query.isError) return <LoadError onRetry={() => void settings.query.refetch()} />;
  if (!settings.query.data) return <SettingsSkeleton />;

  const { register, formState } = form;
  const errors = formState.errors;

  return (
    <form
      onSubmit={form.handleSubmit(async (values) => void (await settings.save(values)))}
      className="flex flex-col gap-6"
      noValidate
    >
      <SettingsCard
        title="Totais exigidos"
        description="Valem para os medidores dos alunos, os avisos de conclusão e os novos envios. Horas já aprovadas não são recalculadas."
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Horas complementares"
            type="number"
            inputMode="numeric"
            min={1}
            description="IN 01/2024 CCOMP: 270 h."
            error={errors.complementarLimit?.message}
            {...register("complementarLimit", { valueAsNumber: true })}
          />
          <TextField
            label="Horas de extensão"
            type="number"
            inputMode="numeric"
            min={1}
            description="IN 03/2024 CCOMP: 330 h."
            error={errors.extensaoLimit?.message}
            {...register("extensaoLimit", { valueAsNumber: true })}
          />
        </div>
      </SettingsCard>

      <SettingsCard
        title="Tipos de atividade complementar"
        description="Como cada tipo do Anexo I é contado. Deixe em branco para sem limite (ou, em horas por unidade, para usar a carga do documento). O limite de estágio também define quanto do estágio conta nas complementares. A pré-análise automática usa estes valores."
      >
        <div className="hidden grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] gap-3 text-xs font-medium text-muted-foreground lg:grid">
          <span>Tipo</span>
          {COLUMNS.map((column) => (
            <span key={column.field}>{column.label}</span>
          ))}
        </div>
        <ul className="flex flex-col divide-y">
          {HOUR_TYPES.map((type) => {
            const rowErrors = errors.types?.[type];
            return (
              <li
                key={type}
                className="grid grid-cols-2 gap-3 py-3 first:pt-0 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] lg:items-start"
              >
                <span className="col-span-2 text-sm lg:col-span-1 lg:pt-2">
                  {COMPLEMENTAR_HOUR_TYPE_LABELS[type]}
                </span>
                {COLUMNS.map((column) => {
                  const error = rowErrors?.[column.field]?.message;
                  const id = `hours-${type}-${column.field}`;
                  return (
                    <div key={column.field} className="flex flex-col gap-1">
                      <label htmlFor={id} className="text-xs text-muted-foreground lg:sr-only">
                        {column.label}
                      </label>
                      <Input
                        id={id}
                        type={column.field === "unit" ? "text" : "number"}
                        inputMode={column.field === "unit" ? undefined : "numeric"}
                        min={column.field === "unit" ? undefined : 1}
                        placeholder={column.placeholder}
                        aria-invalid={error ? true : undefined}
                        aria-label={`${column.label} — ${COMPLEMENTAR_HOUR_TYPE_LABELS[type]}`}
                        className={cn(error && "border-destructive")}
                        {...(column.field === "unit"
                          ? register(`types.${type}.unit`)
                          : register(`types.${type}.${column.field}`, optionalNumber))}
                      />
                      {error ? <span className="text-xs text-destructive">{error}</span> : null}
                    </div>
                  );
                })}
              </li>
            );
          })}
        </ul>
      </SettingsCard>

      <SaveBar isDirty={settings.isDirty} isSaving={settings.isSaving} onDiscard={settings.discard} />
    </form>
  );
}
