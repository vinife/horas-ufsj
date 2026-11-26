import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type TimelineStep = {
  icon: LucideIcon;
  title: string;
  description: React.ReactNode;
  /** Prazo ou momento da etapa (ex.: "a cada 6 meses"). */
  timing?: string;
  /** `branch`: caminho alternativo (ex.: encerramento antecipado). */
  tone?: "default" | "branch";
};

export type TimelinePhase = {
  label?: string;
  steps: TimelineStep[];
};

/** Intervalo entre a entrada de uma etapa e a seguinte. */
const STEP_DELAY_MS = 110;

type ProcessTimelineProps = {
  phases: TimelinePhase[];
  className?: string;
};

/**
 * Linha do tempo vertical: as etapas entram de cima para baixo e a linha
 * entre os ícones é "desenhada" logo depois de cada etapa.
 */
export function ProcessTimeline({ phases, className }: ProcessTimelineProps) {
  let index = 0;
  const total = phases.reduce((sum, phase) => sum + phase.steps.length, 0);

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {phases.map((phase, phaseIndex) => (
        <section key={phase.label ?? phaseIndex} className="flex flex-col gap-3">
          {phase.label ? (
            <h3
              className="animate-in fade-in fill-mode-both text-xs font-medium tracking-wide text-muted-foreground uppercase motion-reduce:animate-none"
              style={{ animationDelay: `${index * STEP_DELAY_MS}ms` }}
            >
              {phase.label}
            </h3>
          ) : null}

          <ol className="flex flex-col">
            {phase.steps.map((step) => {
              const position = index++;
              const isLast = position === total - 1;
              const delay = position * STEP_DELAY_MS;
              const Icon = step.icon;

              return (
                <li
                  key={step.title}
                  className="relative flex gap-3 pb-5 last:pb-0"
                >
                  {!isLast ? (
                    <span
                      aria-hidden
                      className="animate-grow-y absolute top-9 bottom-0 left-[17px] w-px origin-top bg-border motion-reduce:animate-none"
                      style={{ animationDelay: `${delay + 80}ms` }}
                    />
                  ) : null}

                  <span
                    aria-hidden
                    className={cn(
                      "animate-in fade-in zoom-in-75 fill-mode-both relative z-10 flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted text-foreground duration-300 motion-reduce:animate-none",
                      step.tone === "branch" &&
                        "border-dashed bg-card text-muted-foreground",
                    )}
                    style={{ animationDelay: `${delay}ms` }}
                  >
                    <Icon className="size-4" />
                  </span>

                  <div
                    className="animate-in fade-in slide-in-from-top-1 fill-mode-both flex min-w-0 flex-col gap-1 pt-1.5 duration-300 motion-reduce:animate-none"
                    style={{ animationDelay: `${delay}ms` }}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="text-sm font-medium text-foreground">
                        {step.title}
                      </p>
                      {step.timing ? (
                        <Badge variant="outline" className="gap-1 font-normal">
                          <Clock aria-hidden />
                          {step.timing}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      {step.description}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
