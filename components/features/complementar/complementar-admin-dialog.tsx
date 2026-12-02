"use client";

import { EntityHistory } from "@/components/features/auditoria/entity-history";
import * as React from "react";
import type { ComplementarHourType } from "@prisma/client";
import { Save, Sparkles } from "lucide-react";
import { notify } from "@/components/ds/feedback/notification";
import { FileViewer } from "@/components/shared/file-viewer/file-viewer";
import { FileViewerDialog } from "@/components/shared/file-viewer/file-viewer-dialog";
import { Badge } from "@/components/ui/badge";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ds/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  COMPLEMENTAR_HOUR_TYPE_LABELS,
  COMPLEMENTAR_HOUR_TYPE_OPTIONS,
} from "@/lib/constants/complementar-hour-types";
import { cn } from "@/lib/utils";
import { EmailSourceBadge } from "./email-source-badge";

type FileStatus = "PENDENTE" | "APROVADO" | "REJEITADO";

export type StudentReviewFile = {
  id: string;
  title: string;
  hours: number;
  status: FileStatus;
  feedback?: string | null;
  fileUrl: string;
  createdAt: string | Date;
  aiStatus?: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED" | "NEEDS_REVIEW" | null;
  aiDecision?: "PENDING" | "APPROVED" | "REJECTED" | null;
  aiSuggestedTitle?: string | null;
  aiSuggestedHours?: number | null;
  aiSuggestedHourType?: ComplementarHourType | null;
  aiFeedback?: unknown;
  complementarHourType?: ComplementarHourType | null;
  source?: "UPLOAD" | "EMAIL";
};

export type StudentReview = {
  id: string;
  name: string | null;
  email: string;
  status: FileStatus;
  files: StudentReviewFile[];
};

type AdminDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  student: StudentReview | null;
  uploadType: "complementar" | "extensao";
  onApprove?: (id: string) => void | Promise<void>;
  onReject?: (id: string) => void | Promise<void>;
  onReview?: (payload: {
    id: string;
    decision: "allow" | "deny";
    hours: number;
    commentary?: string;
    complementarHourType?: ComplementarHourType;
  }) => void | Promise<void>;
};

function formatStatus(status: FileStatus) {
  switch (status) {
    case "APROVADO":
      return { label: "Aprovado", variant: "approved" as const };
    case "REJEITADO":
      return { label: "Recusado", variant: "denied" as const };
    default:
      return { label: "Pendente", variant: "pending" as const };
  }
}

function formatDate(input: string | Date) {
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("pt-BR");
}

function formatAiStatus(aiStatus: StudentReviewFile["aiStatus"]) {
  switch (aiStatus) {
    case "QUEUED":
      return {
        label: "IA",
        title: "A análise da IA está na fila",
        className:
          "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    case "PROCESSING":
      return {
        label: "IA",
        title: "A análise da IA está em andamento",
        className:
          "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      };
    case "COMPLETED":
      return {
        label: "IA",
        title: "A análise da IA foi concluída",
        className:
          "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "FAILED":
      return {
        label: "IA",
        title: "A análise da IA falhou",
        className: "border-destructive/40 bg-destructive/10 text-destructive",
      };
    case "NEEDS_REVIEW":
      return {
        label: "IA",
        title: "A análise da IA precisa de revisão",
        className: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    default:
      return null;
  }
}

function stringifyAiFeedback(aiFeedback: unknown) {
  if (typeof aiFeedback === "string") {
    const text = aiFeedback.trim();
    return text.length > 0 ? text : null;
  }

  if (Array.isArray(aiFeedback)) {
    const text = aiFeedback
      .map((item) => (typeof item === "string" ? item : JSON.stringify(item)))
      .join("; ")
      .trim();
    return text.length > 0 ? text : null;
  }

  if (aiFeedback && typeof aiFeedback === "object") {
    const record = aiFeedback as Record<string, unknown>;

    const directText =
      (typeof record.message === "string" && record.message.trim()) ||
      (typeof record.summary === "string" && record.summary.trim()) ||
      (typeof record.reason === "string" && record.reason.trim()) ||
      (typeof record.error === "string" && record.error.trim());

    if (directText) return directText;

    const serialized = JSON.stringify(record);
    return serialized && serialized !== "{}" ? serialized : null;
  }

  return null;
}

function getAiHoursPlaceholder(file: StudentReviewFile) {
  if (file.aiStatus !== "COMPLETED") return null;
  if (!Number.isFinite(file.aiSuggestedHours ?? NaN)) return null;
  const value = Number(file.aiSuggestedHours);
  if (value < 0 || value > 120) return null;
  return value;
}

function getAiFeedbackPlaceholder(file: StudentReviewFile) {
  if (file.aiStatus !== "COMPLETED") return null;
  if (file.aiDecision !== "REJECTED") return null;
  return stringifyAiFeedback(file.aiFeedback);
}

function getAiSuggestedTitle(file: StudentReviewFile) {
  if (file.aiStatus !== "COMPLETED") return null;
  const title = file.aiSuggestedTitle?.trim();
  return title?.length ? title : null;
}

function getAiSuggestedHourType(file: StudentReviewFile) {
  if (file.aiStatus !== "COMPLETED") return null;
  return file.aiSuggestedHourType ?? null;
}

type ReviewFormState = {
  decision: "allow" | "deny" | null;
  valuedHours: number | null;
  commentary: string;
  hourType: ComplementarHourType | null;
};

function toDecisionFromCertificateStatus(status: FileStatus) {
  if (status === "APROVADO") return "allow" as const;
  if (status === "REJEITADO") return "deny" as const;
  return null;
}

function toDecisionFromAiDecision(file: StudentReviewFile) {
  if (file.aiStatus !== "COMPLETED") return null;
  if (file.aiDecision === "APPROVED") return "allow" as const;
  if (file.aiDecision === "REJECTED") return "deny" as const;
  return null;
}

function getInitialReviewState(file: StudentReviewFile): ReviewFormState {
  const isReviewed = file.status !== "PENDENTE";

  if (isReviewed) {
    return {
      decision: toDecisionFromCertificateStatus(file.status),
      valuedHours: Math.max(0, Math.min(100, file.hours)),
      commentary: file.status === "REJEITADO" ? (file.feedback ?? "") : "",
      hourType: file.complementarHourType ?? null,
    };
  }

  const aiSuggestedHours = getAiHoursPlaceholder(file);
  const aiDecision = toDecisionFromAiDecision(file);
  return {
    decision: aiDecision,
    valuedHours: aiSuggestedHours !== null ? null : 0,
    commentary:
      aiDecision === "deny" ? (getAiFeedbackPlaceholder(file) ?? "") : "",
    hourType: file.complementarHourType ?? getAiSuggestedHourType(file),
  };
}

export function AdminDialog({
  open,
  onOpenChange,
  student,
  uploadType,
  onApprove,
  onReject,
  onReview,
}: AdminDialogProps) {
  // Arquivo aberto em tela cheia (no mobile o viewer embutido é pequeno).
  const [expandedFile, setExpandedFile] = React.useState<{
    url: string;
    name?: string;
  } | null>(null);
  const [reviewStateByFileId, setReviewStateByFileId] = React.useState<
    Record<string, ReviewFormState>
  >({});
  const [savingByFileId, setSavingByFileId] = React.useState<
    Record<string, boolean>
  >({});
  const [openFileId, setOpenFileId] = React.useState<string | null>(null);
  const [renderedFileId, setRenderedFileId] = React.useState<string | null>(
    null,
  );
  const closeTimeoutRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!open || !student) return;

    const nextState: Record<string, ReviewFormState> = {};
    for (const file of student.files) {
      nextState[file.id] = getInitialReviewState(file);
    }

    setReviewStateByFileId(nextState);
    setSavingByFileId({});
  }, [open, student]);

  React.useEffect(() => {
    if (open) return;
    if (closeTimeoutRef.current !== null) {
      window.clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    setOpenFileId(null);
    setRenderedFileId(null);
  }, [open]);

  // Keeps the FileViewer (and the two-column split layout) mounted for the
  // whole accordion-close animation instead of yanking it out the instant
  // the trigger is clicked — unmounting it synchronously with the click
  // shrinks the panel's measured height mid-animation, which confuses
  // Radix's animationend-based Presence tracking and used to require a
  // second click to actually finish closing.
  React.useEffect(() => {
    if (openFileId) {
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
        closeTimeoutRef.current = null;
      }
      setRenderedFileId(openFileId);
    } else if (renderedFileId !== null) {
      closeTimeoutRef.current = window.setTimeout(() => {
        setRenderedFileId(null);
        closeTimeoutRef.current = null;
      }, 250);
    }

    return () => {
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFileId]);

  const updateFileState = React.useCallback(
    (fileId: string, updater: (prev: ReviewFormState) => ReviewFormState) => {
      setReviewStateByFileId((prev) => {
        const current = prev[fileId] ?? {
          decision: null,
          valuedHours: 0,
          commentary: "",
          hourType: null,
        };
        return {
          ...prev,
          [fileId]: updater(current),
        };
      });
    },
    [],
  );

  const handleSubmitReview = React.useCallback(
    async (file: StudentReviewFile) => {
      const state = reviewStateByFileId[file.id];
      if (!state) return;

      if (file.status !== "PENDENTE") {
        notify.info(
          "Certificado já avaliado",
          "Outro administrador já avaliou este certificado.",
        );
        return;
      }

      if (state.decision === null) {
        notify.warning(
          "Decisão obrigatória",
          "Escolha aprovar ou recusar antes de salvar.",
        );
        return;
      }

      if (
        state.decision === "allow" &&
        (state.valuedHours === null ||
          !Number.isFinite(state.valuedHours) ||
          state.valuedHours < 0 ||
          state.valuedHours > 100)
      ) {
        notify.error(
          "Horas inválidas",
          "Informe de 0 a 100 horas.",
        );
        return;
      }

      const finalCommentary =
        state.commentary.trim() || getAiFeedbackPlaceholder(file) || "";

      if (state.decision === "deny" && !finalCommentary) {
        notify.warning(
          "Motivo da recusa obrigatório",
          "Explique ao aluno por que o certificado foi recusado.",
        );
        return;
      }

      if (
        uploadType === "complementar" &&
        state.decision === "allow" &&
        state.hourType === null
      ) {
        notify.error(
          "Tipo de horas obrigatório",
          "Escolha o tipo de horas antes de aprovar.",
        );
        return;
      }

      setSavingByFileId((prev) => ({ ...prev, [file.id]: true }));
      try {
        if (onReview) {
          await onReview({
            id: file.id,
            decision: state.decision,
            hours: state.decision === "allow" ? (state.valuedHours ?? 0) : 0,
            commentary: finalCommentary || undefined,
            ...(uploadType === "complementar" && state.decision === "allow"
              ? { complementarHourType: state.hourType ?? undefined }
              : {}),
          });
        } else if (state.decision === "allow") {
          // O código anterior para onApprove e onReject foi movido para dentro do onReview
          // para centralizar a lógica e permitir a atualização local do estado.
          // Esta parte do código pode ser removida se a migração para onReview for completa.
          // Por enquanto, manteremos a lógica de atualização local aqui também.
          updateFileState(file.id, (prev) => ({
            ...prev,
            status: "APROVADO",
          }));
          if (!onApprove) {
            notify.info(
              "Não foi possível salvar",
              "Recarregue a página e tente novamente.",
            );
            return;
          }
          await onApprove(file.id);
        } else {
          // Atualiza o estado local para "REJEITADO"
          updateFileState(file.id, (prev) => ({
            ...prev,
            status: "REJEITADO",
          }));
          if (!onReject) {
            notify.info(
              "Não foi possível salvar",
              "Recarregue a página e tente novamente.",
            );
            return;
          }
          await onReject(file.id);
        }

        // Atualiza o estado local do arquivo para refletir a avaliação
        updateFileState(file.id, (prev) => ({
          ...prev,
          status: state.decision === "allow" ? "APROVADO" : "REJEITADO",
          hours: state.valuedHours ?? file.hours,
          feedback: finalCommentary || file.feedback,
        }));

        notify.success(
          state.decision === "allow" ? "Certificado aprovado" : "Certificado recusado",
        );
      } catch (error) {
        notify.error(
          "Não foi possível salvar a avaliação",
          error instanceof Error
            ? error.message
            : "Tente novamente em instantes.",
        );
      } finally {
        setSavingByFileId((prev) => ({ ...prev, [file.id]: false }));
      }
    },
    [
      onApprove,
      onReject,
      onReview,
      reviewStateByFileId,
      uploadType,
      updateFileState,
    ],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{student?.name ?? "Aluno"}</DialogTitle>
          <DialogDescription>
            {student?.email ?? "-"} · Certificados pendentes de avaliação
          </DialogDescription>
        </DialogHeader>

        {!student || student.files.length === 0 ? (
          <div className="rounded-lg border p-4 text-sm text-muted-foreground">
            Nenhum arquivo pendente.
          </div>
        ) : (
          <Accordion
            type="single"
            collapsible
            value={openFileId ?? ""}
            onValueChange={(value) => setOpenFileId(value || null)}
          >
            {student.files.map((file) => {
              const status = formatStatus(file.status);
              const isReviewed = file.status !== "PENDENTE";
              const aiStatus = formatAiStatus(file.aiStatus);
              const aiSuggestedTitle = getAiSuggestedTitle(file);
              const aiHoursPlaceholder = getAiHoursPlaceholder(file);
              const aiHourType = getAiSuggestedHourType(file);
              const state =
                reviewStateByFileId[file.id] ?? getInitialReviewState(file);
              const isDenied = state.decision === "deny";
              const isSaving = savingByFileId[file.id] === true;
              const isOpen = renderedFileId === file.id;

              return (
                <AccordionItem key={file.id} value={file.id}>
                  <AccordionTrigger>
                    <div className="flex w-full flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {file.title}
                        </span>
                        {aiSuggestedTitle ? (
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                            {aiSuggestedTitle}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2 sm:gap-3">
                        <span className="text-xs text-muted-foreground">
                          {formatDate(file.createdAt)}
                        </span>
                        <EmailSourceBadge source={file.source} />
                        {aiStatus ? (
                          <Badge
                            variant="outline"
                            className={cn(
                              "gap-1 border-dashed",
                              aiStatus.className,
                            )}
                            title={aiStatus.title}
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            {aiStatus.label}
                          </Badge>
                        ) : null}
                        <Badge variant={status.variant}>
                          {status.label}
                        </Badge>
                      </div>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="grid gap-4 pt-2">
                    <div
                      className={cn(
                        "grid gap-4",
                        isOpen && "lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-3",
                      )}
                    >
                      <div className="grid gap-4">
                          <div className="grid w-full gap-4 sm:grid-cols-[minmax(0,1fr)_9rem] sm:items-end">
                            <div className="grid gap-2">
                              <span className="text-sm font-medium">
                                Decisão
                              </span>
                              <RadioGroup
                                value={state.decision ?? undefined}
                                onValueChange={(value) => {
                                  if (isReviewed) return;
                                  if (value !== "allow" && value !== "deny")
                                    return;
                                  updateFileState(file.id, (prev) => ({
                                    ...prev,
                                    decision: value,
                                    commentary:
                                      value === "deny" ? prev.commentary : "",
                                  }));
                                }}
                                className="grid grid-cols-2 gap-2 sm:gap-3"
                                disabled={isReviewed}
                              >
                                <label className="flex min-h-11 sm:min-h-9 items-center gap-2 rounded-md border px-3 py-2 text-sm disabled:opacity-70">
                                  <RadioGroupItem value="allow" />
                                  Aprovar
                                </label>
                                <label className="flex min-h-11 sm:min-h-9 items-center gap-2 rounded-md border px-3 py-2 text-sm disabled:opacity-70">
                                  <RadioGroupItem value="deny" />
                                  Recusar
                                </label>
                              </RadioGroup>
                            </div>

                            <div className="grid gap-2">
                              <label className="text-sm font-medium">
                                Horas aprovadas
                              </label>
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                className="min-h-11 sm:min-h-9"
                                inputMode="numeric"
                                placeholder={
                                  aiHoursPlaceholder !== null
                                    ? String(aiHoursPlaceholder)
                                    : "Horas"
                                }
                                value={
                                  state.valuedHours === null
                                    ? ""
                                    : String(state.valuedHours)
                                }
                                disabled={isReviewed}
                                onKeyDown={(event) => {
                                  if (
                                    event.key === "e" ||
                                    event.key === "E" ||
                                    event.key === "+" ||
                                    event.key === "-"
                                  ) {
                                    event.preventDefault();
                                  }
                                }}
                                onChange={(event) => {
                                  if (isReviewed) return;
                                  const value = event.target.value;
                                  const parsed = Number(value);
                                  updateFileState(file.id, (prev) => ({
                                    ...prev,
                                    valuedHours:
                                      value.trim().length === 0
                                        ? null
                                        : Number.isFinite(parsed)
                                          ? parsed
                                          : null,
                                  }));
                                }}
                              />
                            </div>
                          </div>

                          {uploadType === "complementar" ? (
                            <div className="grid gap-2">
                              <label className="text-sm font-medium">
                                Tipo de horas
                              </label>
                              <Select
                                value={state.hourType ?? undefined}
                                onValueChange={(value) => {
                                  if (isReviewed) return;
                                  updateFileState(file.id, (prev) => ({
                                    ...prev,
                                    hourType: value as ComplementarHourType,
                                  }));
                                }}
                                disabled={isReviewed}
                              >
                                <SelectTrigger className="w-full">
                                  <SelectValue placeholder="Selecione o tipo de horas" />
                                </SelectTrigger>
                                <SelectContent>
                                  {COMPLEMENTAR_HOUR_TYPE_OPTIONS.map(
                                    (option) => (
                                      <SelectItem
                                        key={option.value}
                                        value={option.value}
                                      >
                                        {option.label}
                                      </SelectItem>
                                    ),
                                  )}
                                </SelectContent>
                              </Select>
                              {!isReviewed && aiHourType ? (
                                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                                  Sugestão da IA:{" "}
                                  {COMPLEMENTAR_HOUR_TYPE_LABELS[aiHourType]}
                                  {state.hourType !== aiHourType
                                    ? " (alterado)"
                                    : null}
                                </span>
                              ) : null}
                            </div>
                          ) : null}

                          <div
                            className={cn(
                              "grid overflow-hidden transition-all duration-300 ease-out",
                              isDenied
                                ? "grid-rows-[1fr] opacity-100"
                                : "pointer-events-none grid-rows-[0fr] opacity-0",
                            )}
                          >
                            <div className="min-h-0">
                              <div className="grid gap-2">
                                <label className="text-sm font-medium">
                                  Motivo da recusa
                                </label>
                                <textarea
                                  className="min-h-28 w-full resize-y rounded-md border border-input bg-transparent dark:bg-input/30 px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
                                  disabled={isReviewed || !isDenied}
                                  placeholder={
                                    !isReviewed &&
                                    getAiFeedbackPlaceholder(file)
                                      ? (getAiFeedbackPlaceholder(file) ?? "")
                                      : "Explique ao aluno por que o certificado foi recusado"
                                  }
                                  value={state.commentary}
                                  onChange={(event) => {
                                    if (isReviewed) return;
                                    updateFileState(file.id, (prev) => ({
                                      ...prev,
                                      commentary: event.target.value,
                                    }));
                                  }}
                                />
                              </div>
                            </div>
                          </div>

                      </div>

                      {isOpen ? (
                        <FileViewer
                          fileUrl={`/api/files/certificate/${file.id}`}
                          fileName={file.title}
                          className="h-64 lg:h-full"
                          onExpand={() =>
                            setExpandedFile({ url: `/api/files/certificate/${file.id}`, name: file.title })
                          }
                        />
                      ) : null}
                    </div>

                    <EntityHistory entityType="Certificate" entityId={file.id} />

                    <div className="flex w-full justify-end border-t pt-4">
                      <Button
                        size="sm"
                        intent="primary"
                        disabled={isSaving || isReviewed}
                        onClick={() => handleSubmitReview(file)}
                        className="min-h-11 sm:min-h-9 w-full gap-2 sm:w-auto sm:min-w-32"
                      >
                        {isSaving ? (
                          <>
                            <Spinner className="h-4 w-4" />
                            Salvando…
                          </>
                        ) : isReviewed ? (
                          <>
                            <Save className="h-4 w-4" />
                            Avaliado
                          </>
                        ) : (
                          <>
                            <Save className="h-4 w-4" />
                            Salvar
                          </>
                        )}
                      </Button>
                    </div>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        )}
        <FileViewerDialog
          open={expandedFile !== null}
          onOpenChange={(open) => {
            if (!open) setExpandedFile(null);
          }}
          fileUrl={expandedFile?.url ?? ""}
          fileName={expandedFile?.name}
        />
      </DialogContent>
    </Dialog>
  );
}
