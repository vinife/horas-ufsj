"use client";

import * as React from "react";
import { markOnboardingSeenAction } from "@/app/actions/onboarding";
import { useAuth } from "@/components/providers/auth-provider";
import type { OnboardingKey } from "@/lib/schemas/onboarding.schema";

/** Espera a página aparecer antes de abrir o onboarding pela primeira vez. */
const AUTO_OPEN_DELAY_MS = 350;

/**
 * Controla o "Como funciona" de uma aba: abre sozinho na primeira visita
 * (enquanto a chave não estiver em `onboardingSeen`) e marca como visto
 * ao fechar.
 */
export function useOnboarding(key: OnboardingKey) {
  const { user } = useAuth();
  const [open, setOpen] = React.useState(false);
  // Marcado localmente ao fechar, sem esperar o servidor.
  const [seenLocally, setSeenLocally] = React.useState(false);

  const alreadySeen =
    seenLocally || (user?.onboardingSeen.includes(key) ?? true);

  React.useEffect(() => {
    if (alreadySeen) return;
    const timer = window.setTimeout(() => setOpen(true), AUTO_OPEN_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [alreadySeen]);

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      setOpen(next);
      if (next || alreadySeen) return;
      setSeenLocally(true);
      // Falha aqui só faz o onboarding reaparecer na próxima visita.
      void markOnboardingSeenAction(key);
    },
    [alreadySeen, key],
  );

  return { open, setOpen: handleOpenChange };
}
