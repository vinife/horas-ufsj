"use client";

import * as React from "react";
import { Controller } from "react-hook-form";
import { Badge } from "@/components/ui/badge";
import {
  INBOX_MODALITIES,
  INBOX_MODALITY_LABELS,
  SUPPORTED_INBOX_MODALITIES,
  type InboxModality,
} from "@/lib/settings/definitions/mail-inboxes";
import {
  ConnectionTestButton,
  ConnectionTestResult,
  useConnectionTest,
} from "./connection-test";
import {
  ConfirmDialog,
  LoadError,
  SaveBar,
  SecretField,
  SettingsCard,
  SettingsSkeleton,
  SwitchField,
  TextField,
} from "./form-parts";
import { useGuardedSave } from "./use-guarded-save";
import { useSettingForm, type SettingFormController } from "./use-setting-form";

const SUPPORTED = new Set<InboxModality>(SUPPORTED_INBOX_MODALITIES);

const DESCRIPTIONS: Record<InboxModality, string> = {
  COMPLEMENTAR:
    "Pedidos recebidos viram certificados de horas complementares e seguem para análise automática.",
  EXTENSAO: "Pedidos recebidos criam projetos ou certificados de extensão conforme as regras da aba.",
  ESTAGIO: "Pedidos recebidos criam submissões ou documentos de estágio conforme as regras da aba.",
};

function InboxCard({
  modality,
  settings,
  test,
}: {
  modality: InboxModality;
  settings: SettingFormController<"mail.inboxes">;
  test: ReturnType<typeof useConnectionTest>;
}) {
  const { form } = settings;
  const { register, control, watch, formState } = form;
  const supported = SUPPORTED.has(modality);
  const errors = formState.errors.boxes?.[modality];
  const enabled = watch(`boxes.${modality}.enabled`);
  const passPath = `boxes.${modality}.pass`;

  return (
    <SettingsCard
      title={INBOX_MODALITY_LABELS[modality]}
      description={DESCRIPTIONS[modality]}
      action={supported ? undefined : <Badge variant="outline">Em breve</Badge>}
    >
      <Controller
        control={control}
        name={`boxes.${modality}.enabled`}
        render={({ field }) => (
          <SwitchField
            label="Ler esta caixa"
            checked={field.value}
            onCheckedChange={field.onChange}
            disabled={!supported}
          />
        )}
      />

      <TextField
        label="Conta do sistema autorizada a importar"
        placeholder={modality === "COMPLEMENTAR" ? "atvcomp_ccomp@ufsj.edu.br" : modality === "EXTENSAO" ? "extensao_ccomp@ufsj.edu.br" : "estagio_ccomp@ufsj.edu.br"}
        autoComplete="off"
        error={errors?.importerEmail?.message}
        {...register(`boxes.${modality}.importerEmail`)}
      />

      <fieldset disabled={!supported || !enabled} className="flex flex-col gap-5 disabled:opacity-60">
        <div className="grid gap-5 sm:grid-cols-[1fr_8rem]">
          <TextField
            label="Servidor IMAP"
            placeholder="imap.ufsj.edu.br"
            autoComplete="off"
            error={errors?.host?.message}
            {...register(`boxes.${modality}.host`)}
          />
          <TextField
            label="Porta"
            type="number"
            inputMode="numeric"
            error={errors?.port?.message}
            {...register(`boxes.${modality}.port`, { valueAsNumber: true })}
          />
        </div>
        <Controller
          control={control}
          name={`boxes.${modality}.secure`}
          render={({ field }) => (
            <SwitchField
              label="SSL/TLS"
              description="Ligado na porta 993 (padrão). Desligue só para servidores sem criptografia."
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          )}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Usuário"
            placeholder="certificados@ufsj.edu.br"
            autoComplete="off"
            error={errors?.user?.message}
            {...register(`boxes.${modality}.user`)}
          />
          <SecretField
            label="Senha"
            hasValue={Boolean(settings.secrets[passPath])}
            encryptionReady={settings.encryptionReady}
            cleared={settings.clearSecrets.includes(passPath)}
            onClearChange={(clear) => settings.toggleClearSecret(passPath, clear)}
            error={errors?.pass?.message}
            {...register(`boxes.${modality}.pass`)}
          />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Pasta"
            placeholder="INBOX"
            error={errors?.folder?.message}
            {...register(`boxes.${modality}.folder`)}
          />
          <TextField
            label="Intervalo de leitura (segundos)"
            type="number"
            inputMode="numeric"
            min={10}
            error={errors?.pollIntervalSec?.message}
            {...register(`boxes.${modality}.pollIntervalSec`, { valueAsNumber: true })}
          />
        </div>
      </fieldset>

      {supported ? (
        <div className="flex flex-col gap-3">
          <div>
            <ConnectionTestButton
              status={test.status}
              label="Testar caixa"
              onTest={() => void test.run({ kind: "inbox", modality, value: form.getValues() })}
            />
          </div>
          <ConnectionTestResult status={test.status} />
        </div>
      ) : null}
    </SettingsCard>
  );
}

export function InboxForms() {
  const settings = useSettingForm("mail.inboxes");
  const { form } = settings;
  const tests: Record<InboxModality, ReturnType<typeof useConnectionTest>> = {
    COMPLEMENTAR: useConnectionTest(),
    EXTENSAO: useConnectionTest(),
    ESTAGIO: useConnectionTest(),
  };
  // Qualquer caixa com teste falho pede confirmação ao salvar.
  const failed = Object.values(tests).find(
    (test) => test.status.state === "done" && !test.status.ok,
  );
  const resetAll = React.useCallback(() => {
    for (const test of [tests.COMPLEMENTAR, tests.EXTENSAO, tests.ESTAGIO]) test.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset é estável
  }, []);
  const guarded = useGuardedSave(
    form,
    { status: failed?.status ?? { state: "idle" }, reset: resetAll },
    settings.save,
  );

  if (settings.query.isError) return <LoadError onRetry={() => void settings.query.refetch()} />;
  if (!settings.query.data) return <SettingsSkeleton />;

  const { register, control, watch, formState } = form;
  const requireSenderAuth = watch("requireSenderAuth");

  return (
    <form onSubmit={guarded.onSubmit} className="flex flex-col gap-6" noValidate>
      <SettingsCard
        title="Verificação do remetente"
        description="Impede que alguém se passe por um aluno usando o e-mail dele."
      >
        <Controller
          control={control}
          name="requireSenderAuth"
          render={({ field }) => (
            <SwitchField
              label="Exigir remetente autenticado (DKIM/DMARC)"
              description="Só aceita e-mails que o servidor de entrada confirmou como enviados pelo domínio do remetente. Recomendado."
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          )}
        />
        <TextField
          label="Identificador do servidor de entrada (authserv-id)"
          placeholder="mx.google.com"
          disabled={!requireSenderAuth}
          description="Aparece no início do cabeçalho Authentication-Results dos e-mails recebidos. No Gmail/Google Workspace é mx.google.com."
          error={formState.errors.authservId?.message}
          {...register("authservId")}
        />
      </SettingsCard>

      {INBOX_MODALITIES.map((modality) => (
        <InboxCard key={modality} modality={modality} settings={settings} test={tests[modality]} />
      ))}

      <SaveBar isDirty={settings.isDirty} isSaving={settings.isSaving} onDiscard={settings.discard} />

      <ConfirmDialog
        open={guarded.confirmOpen}
        onOpenChange={guarded.setConfirmOpen}
        title="O teste de conexão falhou"
        description="Deseja salvar mesmo assim?"
        confirmLabel="Salvar mesmo assim"
        onConfirm={guarded.confirmSave}
      />
    </form>
  );
}
