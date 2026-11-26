"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, type FieldValues, type Path, type Resolver } from "react-hook-form";
import { getSettingsAction, saveSettingsAction } from "@/app/actions/admin/settings";
import { notify } from "@/components/ds/feedback/notification";
import { HOUR_LIMITS_QUERY_KEY } from "@/components/shared/hour-limits/use-hour-limits";
import { ActionError, unwrap } from "@/lib/action-result";
import { SETTINGS, type SettingKey, type SettingValues } from "@/lib/settings/registry";
import { useTrackDirty } from "./unsaved-changes";

export function settingQueryKey(key: SettingKey) {
  return ["admin-settings", key] as const;
}

/**
 * Formulário de uma seção de configuração: carrega a versão atual, valida
 * com o MESMO schema zod do servidor e grava com controle de versão (409 se
 * outra pessoa salvou antes).
 */
export function useSettingForm<K extends SettingKey>(key: K) {
  type Values = SettingValues[K] & FieldValues;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: settingQueryKey(key),
    queryFn: async () => unwrap(await getSettingsAction(key)),
  });

  // `values`: o formulário acompanha o valor salvo (o react-hook-form só
  // reinicia quando o conteúdo muda, não a cada refetch igual).
  const form = useForm<Values>({
    resolver: zodResolver(SETTINGS[key].schema as never) as unknown as Resolver<Values>,
    mode: "onTouched",
    values: query.data?.value as Values | undefined,
  });

  const [clearSecrets, setClearSecrets] = React.useState<string[]>([]);
  const [isSaving, setIsSaving] = React.useState(false);
  const isDirty = form.formState.isDirty || clearSecrets.length > 0;
  useTrackDirty(key, isDirty);

  const save = React.useCallback(
    async (values: Values) => {
      if (!query.data) return false;
      setIsSaving(true);
      try {
        const payload = unwrap(
          await saveSettingsAction({
            key,
            value: values as SettingValues[K],
            expectedVersion: query.data.version,
            clearSecrets,
          }),
        );
        queryClient.setQueryData(settingQueryKey(key), payload);
        form.reset(payload.value as Values);
        setClearSecrets([]);
        if (key === "hours") void queryClient.invalidateQueries({ queryKey: HOUR_LIMITS_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: ["admin-settings-audit"] });
        notify.success("Configurações salvas");
        return true;
      } catch (error) {
        if (error instanceof ActionError) {
          for (const issue of error.issues ?? []) {
            form.setError(issue.path as Path<Values>, { message: issue.message });
          }
          notify.error(
            error.status === 409 ? "Configuração alterada por outra pessoa" : "Não foi possível salvar",
            error.message,
          );
        } else {
          notify.error("Não foi possível salvar", "Tente novamente em instantes.");
        }
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [clearSecrets, form, key, query.data, queryClient],
  );

  const discard = React.useCallback(() => {
    if (query.data) form.reset(query.data.value as Values);
    setClearSecrets([]);
  }, [form, query.data]);

  return {
    query,
    form,
    save,
    discard,
    isSaving,
    isDirty,
    secrets: query.data?.secrets ?? {},
    encryptionReady: query.data?.encryptionReady ?? false,
    clearSecrets,
    toggleClearSecret: (path: string, clear: boolean) =>
      setClearSecrets((current) =>
        clear ? [...new Set([...current, path])] : current.filter((item) => item !== path),
      ),
  };
}

export type SettingFormController<K extends SettingKey> = ReturnType<typeof useSettingForm<K>>;
