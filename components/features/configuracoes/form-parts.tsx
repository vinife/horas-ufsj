"use client";

import * as React from "react";
import { KeyRound, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** Cartão de uma seção de configuração (título, descrição e ações à direita). */
export function SettingsCard({
  title,
  description,
  action,
  children,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <Card.Header>
        <Card.Title>{title}</Card.Title>
        {description ? <Card.Description>{description}</Card.Description> : null}
        {action ? <Card.Action>{action}</Card.Action> : null}
      </Card.Header>
      <Card.Content className="flex flex-col gap-5">{children}</Card.Content>
    </Card>
  );
}

type TextFieldProps = React.ComponentProps<typeof Input> & {
  label: string;
  description?: React.ReactNode;
  error?: string;
};

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, description, error, id, className, ...props },
  ref,
) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  return (
    <Field data-invalid={error ? true : undefined} className={className}>
      <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
      <Input ref={ref} id={inputId} aria-invalid={error ? true : undefined} {...props} />
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      <FieldError>{error}</FieldError>
    </Field>
  );
});

export function SwitchField({
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: {
  label: string;
  description?: React.ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = React.useId();
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border p-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
    </div>
  );
}

type SecretFieldProps = Omit<React.ComponentProps<"input">, "type" | "ref"> & {
  label: string;
  /** Já existe um valor salvo (o valor nunca chega ao navegador) */
  hasValue: boolean;
  /** Sem SETTINGS_ENCRYPTION_KEY não dá para salvar segredos novos */
  encryptionReady: boolean;
  cleared: boolean;
  onClearChange: (clear: boolean) => void;
  error?: string;
  /** Texto com várias linhas (ex.: chave privada). Não é mascarado enquanto se digita. */
  multiline?: boolean;
};

/**
 * Campo secreto: em branco = manter o valor salvo; preenchido = substituir.
 * O valor salvo nunca é exibido.
 */
export const SecretField = React.forwardRef<HTMLInputElement & HTMLTextAreaElement, SecretFieldProps>(function SecretField(
  { label, hasValue, encryptionReady, cleared, onClearChange, error, id, multiline, ...props },
  ref,
) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const placeholder = cleared
    ? "Será removida ao salvar"
    : hasValue
      ? "Salva — deixe em branco para manter"
      : "Não informada";

  return (
    <Field data-invalid={error ? true : undefined}>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={inputId} className="gap-1.5">
          <KeyRound className="size-3.5 text-muted-foreground" aria-hidden />
          {label}
        </FieldLabel>
        {hasValue ? (
          <button
            type="button"
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => onClearChange(!cleared)}
          >
            {cleared ? "Manter a salva" : "Remover"}
          </button>
        ) : null}
      </div>
      {multiline ? (
        <Textarea
          ref={ref}
          id={inputId}
          rows={4}
          spellCheck={false}
          autoComplete="off"
          className="font-mono text-xs"
          placeholder={placeholder}
          disabled={!encryptionReady || cleared}
          aria-invalid={error ? true : undefined}
          {...(props as React.ComponentProps<"textarea">)}
        />
      ) : (
        <Input
          ref={ref}
          id={inputId}
          type="password"
          autoComplete="new-password"
          placeholder={placeholder}
          disabled={!encryptionReady || cleared}
          aria-invalid={error ? true : undefined}
          {...props}
        />
      )}
      {!encryptionReady ? (
        <FieldDescription>
          Defina SETTINGS_ENCRYPTION_KEY no servidor para salvar este campo. Enquanto isso, vale o
          valor do arquivo .env.
        </FieldDescription>
      ) : null}
      <FieldError>{error}</FieldError>
    </Field>
  );
});

/** Rodapé com Salvar/Descartar. */
export function SaveBar({
  isDirty,
  isSaving,
  onDiscard,
  extra,
}: {
  isDirty: boolean;
  isSaving: boolean;
  onDiscard: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "sticky bottom-0 z-10 -mx-4 flex flex-col-reverse gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:flex-row sm:items-center sm:justify-between sm:rounded-lg sm:border",
      )}
    >
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {isDirty ? "Há alterações não salvas." : "Tudo salvo."}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {extra}
        <Button type="button" intent="tertiary" className="gap-2" disabled={!isDirty || isSaving} onClick={onDiscard}>
          <RotateCcw className="size-4" />
          Descartar
        </Button>
        <Button type="submit" intent="primary" className="gap-2" disabled={!isDirty || isSaving}>
          {isSaving ? <Spinner className="size-4" /> : <Save className="size-4" />}
          {isSaving ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button intent="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            intent="danger"
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy>
      <Skeleton className="h-40 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <SettingsCard title="Não foi possível carregar as configurações" description="Tente novamente em instantes.">
      <div>
        <Button intent="secondary" onClick={onRetry}>
          Tentar novamente
        </Button>
      </div>
    </SettingsCard>
  );
}
