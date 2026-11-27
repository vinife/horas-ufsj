"use client";

import * as React from "react";
import { Button } from "@/components/ds/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ProcessTimeline } from "./process-timeline";
import type { OnboardingContent } from "./types";

type OnboardingDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  content: OnboardingContent;
};

export function OnboardingDialog({
  open,
  onOpenChange,
  content,
}: OnboardingDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-0 p-0 sm:max-w-lg">
        <DialogHeader className="border-b px-6 pt-6 pb-4 text-left">
          <DialogTitle>Como funciona: {content.title}</DialogTitle>
          <DialogDescription>{content.summary}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {/* O conteúdo desmonta ao fechar, então reabrir já repete a animação.
              Não usar `key={open}`: remontaria a timeline durante a saída e o
              card piscaria. */}
          <ProcessTimeline phases={content.phases} />
          {content.notes ? (
            <div className="mt-5 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              {content.notes}
            </div>
          ) : null}
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-3 border-t px-6 py-4 sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {content.source ? `Regras: ${content.source}` : null}
          </p>
          <Button onClick={() => onOpenChange(false)}>Entendi</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
