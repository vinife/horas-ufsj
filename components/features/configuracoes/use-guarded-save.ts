"use client";

import * as React from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import type { ConnectionTestStatus } from "./connection-test";

/**
 * Se o último teste de conexão (com os valores atuais) falhou, pede
 * confirmação antes de salvar ("Salvar mesmo assim"). Alterar o formulário
 * invalida o resultado do teste.
 */
export function useGuardedSave<T extends FieldValues>(
  form: UseFormReturn<T>,
  test: { status: ConnectionTestStatus; reset: () => void },
  save: (values: T) => Promise<boolean>,
) {
  const [pending, setPending] = React.useState<T | null>(null);
  const { reset } = test;

  React.useEffect(() => {
    const subscription = form.watch((_value, { type }) => {
      if (type === "change") reset();
    });
    return () => subscription.unsubscribe();
  }, [form, reset]);

  const onSubmit = form.handleSubmit(async (values) => {
    if (test.status.state === "done" && !test.status.ok) {
      setPending(values);
      return;
    }
    await save(values);
  });

  return {
    onSubmit,
    confirmOpen: pending !== null,
    setConfirmOpen: (open: boolean) => {
      if (!open) setPending(null);
    },
    confirmSave: () => {
      if (pending) void save(pending);
      setPending(null);
    },
  };
}
