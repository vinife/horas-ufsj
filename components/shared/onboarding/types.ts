import type * as React from "react";
import type { OnboardingKey } from "@/lib/schemas/onboarding.schema";
import type { TimelinePhase } from "./process-timeline";

/** Conteúdo do "Como funciona" de uma aba. */
export type OnboardingContent = {
  key: OnboardingKey;
  /** Nome da aba, usado em "Como funciona: {title}". */
  title: string;
  /** Uma frase resumindo o processo. */
  summary: string;
  phases: TimelinePhase[];
  /** Observações finais (requisitos, exceções). */
  notes?: React.ReactNode;
  /** Norma de origem (ex.: "IN 04/2025 CCOMP"). */
  source?: string;
};
