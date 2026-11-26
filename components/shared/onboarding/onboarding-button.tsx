"use client";

import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ds/button";

type OnboardingButtonProps = {
  onClick: () => void;
};

/** Reabre o "Como funciona" da aba. No mobile mostra só o ícone. */
export function OnboardingButton({ onClick }: OnboardingButtonProps) {
  return (
    <Button
      intent="secondary"
      className={
        // Mobile: ícone leve no canto da linha do título; desktop: botão com texto.
        "gap-2 max-sm:size-9 max-sm:rounded-full max-sm:bg-transparent max-sm:p-0 max-sm:text-muted-foreground max-sm:hover:bg-muted max-sm:hover:text-foreground"
      }
      onClick={onClick}
      aria-label="Como funciona"
      title="Como funciona"
    >
      <CircleHelp aria-hidden />
      <span className="max-sm:sr-only">Como funciona</span>
    </Button>
  );
}
