"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ds/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  EMAIL_TEMPLATES,
  renderTemplatePreview,
  TEMPLATE_IDS,
  type TemplateId,
} from "@/lib/email/template-definitions";
import { cn } from "@/lib/utils";
import { LoadError, SaveBar, SettingsCard, SettingsSkeleton, TextField } from "./form-parts";
import { useSettingForm } from "./use-setting-form";

type EditableField = "subject" | "title" | "body";

export function TemplatesForm() {
  const settings = useSettingForm("mail.templates");
  const { form } = settings;
  const [selected, setSelected] = React.useState<TemplateId>(TEMPLATE_IDS[0]);
  const [focused, setFocused] = React.useState<EditableField>("body");
  const fieldRefs = React.useRef<Partial<Record<EditableField, HTMLInputElement | HTMLTextAreaElement | null>>>({});

  const values = form.watch(selected);
  const preview = React.useMemo(
    () =>
      values && typeof values.subject === "string" && typeof values.title === "string" && typeof values.body === "string"
        ? renderTemplatePreview(selected, values)
        : null,
    [selected, values],
  );

  if (settings.query.isError) return <LoadError onRetry={() => void settings.query.refetch()} />;
  if (!settings.query.data) return <SettingsSkeleton />;

  const definition = EMAIL_TEMPLATES[selected];
  const errors = form.formState.errors[selected];

  const insertVariable = (name: string) => {
    const element = fieldRefs.current[focused];
    const path = `${selected}.${focused}` as const;
    const current = form.getValues(path) ?? "";
    const token = `{{${name}}}`;
    const start = element?.selectionStart ?? current.length;
    const end = element?.selectionEnd ?? current.length;
    form.setValue(path, current.slice(0, start) + token + current.slice(end), {
      shouldDirty: true,
      shouldValidate: true,
    });
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const restoreDefaults = () => {
    for (const field of ["subject", "title", "body"] as const) {
      form.setValue(`${selected}.${field}`, definition.defaults[field], {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  };

  const registerField = (field: EditableField) => {
    const registration = form.register(`${selected}.${field}`);
    return {
      ...registration,
      ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => {
        registration.ref(element);
        fieldRefs.current[field] = element;
      },
      onFocus: () => setFocused(field),
    };
  };

  return (
    <form
      onSubmit={form.handleSubmit(async (formValues) => void (await settings.save(formValues)))}
      className="flex flex-col gap-6"
      noValidate
    >
      <SettingsCard title="Templates" description="Textos dos e-mails enviados pelo sistema.">
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Template">
          {TEMPLATE_IDS.map((id) => {
            const template = EMAIL_TEMPLATES[id];
            const active = id === selected;
            const hasError = Boolean(form.formState.errors[id]);
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSelected(id)}
                className={cn(
                  "flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors",
                  active ? "border-primary bg-primary/5" : "hover:bg-muted",
                  hasError && "border-destructive",
                )}
              >
                <span className="text-sm font-medium">{template.label}</span>
                <span className="text-xs text-muted-foreground">{template.description}</span>
              </button>
            );
          })}
        </div>
      </SettingsCard>

      <SettingsCard
        key={selected}
        title={definition.label}
        description="Clique numa variável para inseri-la onde está o cursor. Use **texto** para negrito e uma linha em branco para separar parágrafos."
        action={
          <Button type="button" intent="tertiary" className="gap-2" onClick={restoreDefaults}>
            <RotateCcw className="size-4" />
            Restaurar padrão
          </Button>
        }
      >
        <div className="flex flex-wrap gap-2" aria-label="Variáveis disponíveis">
          {definition.variables.map((variable) => (
            <button
              key={variable.name}
              type="button"
              title={variable.description}
              onClick={() => insertVariable(variable.name)}
              className="rounded-md border bg-muted/50 px-2 py-1 font-mono text-xs hover:bg-muted"
            >
              {`{{${variable.name}}}`}
            </button>
          ))}
        </div>
        <ul className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
          {definition.variables.map((variable) => (
            <li key={variable.name}>
              <span className="font-mono">{`{{${variable.name}}}`}</span>: {variable.description}
            </li>
          ))}
        </ul>

        <TextField label="Assunto" error={errors?.subject?.message} {...registerField("subject")} />
        <TextField label="Título" error={errors?.title?.message} {...registerField("title")} />
        <Field data-invalid={errors?.body ? true : undefined}>
          <FieldLabel htmlFor={`template-body-${selected}`}>Corpo</FieldLabel>
          <Textarea
            id={`template-body-${selected}`}
            rows={10}
            aria-invalid={errors?.body ? true : undefined}
            {...registerField("body")}
          />
          <FieldDescription>
            Os valores das variáveis são inseridos sem formatação: nada digitado por alunos vira HTML.
          </FieldDescription>
          <FieldError>{errors?.body?.message}</FieldError>
        </Field>
      </SettingsCard>

      <SettingsCard title="Prévia" description="Com dados fictícios.">
        {preview ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              <span className="text-muted-foreground">Assunto: </span>
              {preview.subject}
            </p>
            <iframe
              title="Prévia do e-mail"
              sandbox=""
              srcDoc={`<!doctype html><html><body style="margin:16px;background:#fff">${preview.html}</body></html>`}
              className="h-96 w-full rounded-lg border bg-white"
            />
          </div>
        ) : null}
      </SettingsCard>

      <SaveBar isDirty={settings.isDirty} isSaving={settings.isSaving} onDiscard={settings.discard} />
    </form>
  );
}
