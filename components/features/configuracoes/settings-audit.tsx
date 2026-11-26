"use client";

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ds/button";
import { LoadError, SaveBar, SettingsCard, SettingsSkeleton, TextField } from "./form-parts";
import { useSettingForm } from "./use-setting-form";

function retentionHint(days: number) {
  if (!Number.isFinite(days)) return "";
  if (days === 0) return "Os registros nunca são apagados.";
  const years = days / 365;
  return years >= 1 && Number.isInteger(Math.round(years * 10) / 10)
    ? `Cerca de ${String(Math.round(years * 10) / 10).replace(".", ",")} ${years >= 1.95 ? "anos" : "ano"}.`
    : `${days} ${days === 1 ? "dia" : "dias"}.`;
}

export function SettingsAudit() {
  const settings = useSettingForm("audit");
  const { form } = settings;

  if (settings.query.isError) return <LoadError onRetry={() => void settings.query.refetch()} />;
  if (!settings.query.data) return <SettingsSkeleton />;

  const days = form.watch("retentionDays");

  return (
    <form
      onSubmit={form.handleSubmit(async (values) => void (await settings.save(values)))}
      className="flex flex-col gap-6"
      noValidate
    >
      <SettingsCard
        title="Trilha de auditoria"
        description="Registro de quem fez o quê no sistema. A consulta fica numa página própria, para quem tem a permissão de auditoria."
        action={
          <Button asChild intent="tertiary" className="gap-2">
            <Link href="/admin/auditoria">
              <ExternalLink className="size-4" />
              Abrir auditoria
            </Link>
          </Button>
        }
      >
        <TextField
          label="Guardar registros por (dias)"
          type="number"
          inputMode="numeric"
          min={0}
          description={`${retentionHint(Number(days))} Registros mais antigos são apagados uma vez por dia. Padrão: 1825 dias (5 anos). Use 0 para nunca apagar.`}
          error={form.formState.errors.retentionDays?.message}
          {...form.register("retentionDays", { valueAsNumber: true })}
        />
      </SettingsCard>
      <SaveBar isDirty={settings.isDirty} isSaving={settings.isSaving} onDiscard={settings.discard} />
    </form>
  );
}
