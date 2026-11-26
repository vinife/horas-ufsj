"use client";

import { Controller } from "react-hook-form";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { SmtpAuthMode, SmtpSecurity } from "@/lib/settings/definitions/mail-smtp";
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
import { useSettingForm } from "./use-setting-form";

const SECURITY_OPTIONS: { value: SmtpSecurity; label: string; hint: string }[] = [
  { value: "starttls", label: "STARTTLS", hint: "Porta 587. Criptografa quando o servidor oferecer." },
  { value: "ssl", label: "SSL/TLS", hint: "Porta 465. Conexão criptografada desde o início." },
  { value: "none", label: "Sem criptografia", hint: "Só para servidores locais de teste (ex.: Mailpit)." },
];

const AUTH_OPTIONS: { value: SmtpAuthMode; label: string }[] = [
  { value: "login", label: "Usuário e senha" },
  { value: "none", label: "Sem autenticação" },
  { value: "oauth2", label: "OAuth2 (refresh token)" },
  { value: "service-account", label: "Conta de serviço do Google" },
];

export function SmtpForm() {
  const settings = useSettingForm("mail.smtp");
  const test = useConnectionTest();
  const { form } = settings;
  const guarded = useGuardedSave(form, test, settings.save);

  if (settings.query.isError) return <LoadError onRetry={() => void settings.query.refetch()} />;
  if (!settings.query.data) return <SettingsSkeleton />;

  const { register, control, watch, formState } = form;
  const errors = formState.errors;
  const authMode = watch("authMode");
  const enabled = watch("enabled");

  const secret = (path: "pass" | "oauthClientSecret" | "oauthRefreshToken" | "serviceAccountPrivateKey") => ({
    hasValue: Boolean(settings.secrets[path]),
    encryptionReady: settings.encryptionReady,
    cleared: settings.clearSecrets.includes(path),
    onClearChange: (clear: boolean) => settings.toggleClearSecret(path, clear),
    error: errors[path]?.message,
  });

  return (
    <form onSubmit={guarded.onSubmit} className="flex flex-col gap-6" noValidate>
      <SettingsCard
        title="Envio (SMTP)"
        description="Servidor usado para enviar todas as notificações do sistema."
      >
        <Controller
          control={control}
          name="enabled"
          render={({ field }) => (
            <SwitchField
              label="Enviar e-mails"
              description="Desligado, os e-mails ficam na fila e são enviados quando o envio for religado."
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          )}
        />

        <fieldset disabled={!enabled} className="flex flex-col gap-5 disabled:opacity-60">
          <div className="grid gap-5 sm:grid-cols-[1fr_8rem]">
            <TextField
              label="Servidor"
              placeholder="smtp.ufsj.edu.br"
              autoComplete="off"
              error={errors.host?.message}
              {...register("host")}
            />
            <TextField
              label="Porta"
              type="number"
              inputMode="numeric"
              error={errors.port?.message}
              {...register("port", { valueAsNumber: true })}
            />
          </div>

          <Controller
            control={control}
            name="security"
            render={({ field }) => (
              <Field>
                <FieldLabel htmlFor="smtp-security">Segurança</FieldLabel>
                <Select
                  value={field.value}
                  // O Radix às vezes emite "" (reset do <select> nativo oculto): ignora.
                  onValueChange={(value) => value && field.onChange(value)}
                >
                  <SelectTrigger id="smtp-security" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SECURITY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  {SECURITY_OPTIONS.find((option) => option.value === field.value)?.hint}
                </FieldDescription>
              </Field>
            )}
          />

          <TextField
            label="Remetente"
            placeholder="Horas UFSJ <horas@ufsj.edu.br>"
            description="Nome e e-mail que aparecem para quem recebe."
            error={errors.from?.message}
            {...register("from")}
          />

          <Controller
            control={control}
            name="authMode"
            render={({ field }) => (
              <Field>
                <FieldLabel htmlFor="smtp-auth">Autenticação</FieldLabel>
                <Select
                  value={field.value}
                  // O Radix às vezes emite "" (reset do <select> nativo oculto): ignora.
                  onValueChange={(value) => value && field.onChange(value)}
                >
                  <SelectTrigger id="smtp-auth" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AUTH_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          />

          {authMode !== "none" ? (
            <TextField
              label="Usuário"
              placeholder="horas@ufsj.edu.br"
              autoComplete="off"
              description={
                authMode === "login" ? undefined : "Em branco, usa o e-mail do remetente."
              }
              error={errors.user?.message}
              {...register("user")}
            />
          ) : null}

          {authMode === "login" ? (
            <SecretField label="Senha" {...secret("pass")} {...register("pass")} />
          ) : null}

          {authMode === "oauth2" ? (
            <>
              <TextField
                label="Client ID"
                autoComplete="off"
                error={errors.oauthClientId?.message}
                {...register("oauthClientId")}
              />
              <SecretField label="Client secret" {...secret("oauthClientSecret")} {...register("oauthClientSecret")} />
              <SecretField label="Refresh token" {...secret("oauthRefreshToken")} {...register("oauthRefreshToken")} />
            </>
          ) : null}

          {authMode === "service-account" ? (
            <>
              <TextField
                label="Client ID da conta de serviço"
                autoComplete="off"
                description="A conta precisa de delegação em todo o domínio com o escopo https://mail.google.com/."
                error={errors.serviceAccountClientId?.message}
                {...register("serviceAccountClientId")}
              />
              <SecretField
                label="Chave privada"
                multiline
                {...secret("serviceAccountPrivateKey")}
                {...register("serviceAccountPrivateKey")}
              />
            </>
          ) : null}
        </fieldset>

        <div className="flex flex-col gap-3">
          <div>
            <ConnectionTestButton
              status={test.status}
              onTest={() => void test.run({ kind: "smtp", value: form.getValues() })}
            />
          </div>
          <ConnectionTestResult status={test.status} />
        </div>
      </SettingsCard>

      <SaveBar isDirty={settings.isDirty} isSaving={settings.isSaving} onDiscard={settings.discard} />

      <ConfirmDialog
        open={guarded.confirmOpen}
        onOpenChange={guarded.setConfirmOpen}
        title="O teste de conexão falhou"
        description="Com esta configuração os e-mails podem não ser enviados. Deseja salvar mesmo assim?"
        confirmLabel="Salvar mesmo assim"
        onConfirm={guarded.confirmSave}
      />
    </form>
  );
}
