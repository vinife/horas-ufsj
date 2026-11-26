"use client";

import { EntityHistory } from "@/components/features/auditoria/entity-history";
import * as React from "react";
import {
  Ban,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  Download,
  FileSignature,
  History,
  type LucideIcon,
  MessageSquareWarning,
  Save,
  User,
} from "lucide-react";
import { Button } from "@/components/ds/button";
import { FileViewer } from "@/components/shared/file-viewer/file-viewer";
import { FileViewerDialog } from "@/components/shared/file-viewer/file-viewer-dialog";
import { notify } from "@/components/ds/feedback/notification";
import { UploadInput } from "@/components/shared/upload-input";
import type {
  InternshipDocumentPayload,
  InternshipSubmissionFilePayload,
  InternshipSubmissionPayload,
} from "@/components/features/estagio/internship-card";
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
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_UPLOAD_SIZE_BYTES,
  uploadAccept,
} from "@/lib/schemas/upload.schema";
import {
  canComplete,
  canTerminateEarly,
  formatRuleDate,
  getCertificateChecklist,
  isCertificateReady,
  isValidExtensionEnd,
} from "@/lib/internship/rules";
import { cn } from "@/lib/utils";

export type AdminInternshipRow = {
  id: string;
  userId: string;
  name: string | null;
  email: string;
  status: "PENDING" | "REJECTED" | "ACTIVE" | "COMPLETED" | "TERMINATED";
  company: string | null;
  supervisor: string | null;
  start: string | null;
  end: string | null;
  finalizedAt: string | null;
  feedback: string | null;
  submissions: InternshipSubmissionPayload[];
  documents: InternshipDocumentPayload[];
  certificate: { hours: number | null } | null;
};

type InternshipAdminDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  internship: AdminInternshipRow | null;
  onReviewSubmission?: (payload: SubmissionReviewPayload) => Promise<void>;
  onReviewDocument?: (payload: {
    documentId: string;
    decision: "allow" | "deny";
    commentary?: string;
  }) => Promise<void>;
  onFinalize?: (payload: {
    status: "COMPLETED" | "TERMINATED";
  }) => Promise<void>;
  onSetHours?: (payload: { hours: number }) => Promise<void>;
};

export type SubmissionReviewPayload =
  | {
      submissionId: string;
      decision: "allow";
      company: string;
      supervisor: string;
      start: string;
      end: string;
      file: File;
    }
  | { submissionId: string; decision: "deny"; commentary: string };

type ReviewState = {
  decision: "allow" | "deny" | null;
  commentary: string;
  // Dados do estágio e termo assinado (somente para submissões)
  company: string;
  supervisor: string;
  start: string;
  end: string;
  signedFile: File | null;
};

const EMPTY_REVIEW_STATE: ReviewState = {
  decision: null,
  commentary: "",
  company: "",
  supervisor: "",
  start: "",
  end: "",
  signedFile: null,
};

type AccordionEntry =
  | { type: "submission"; id: string; createdAt: string; data: InternshipSubmissionPayload }
  | { type: "document"; id: string; createdAt: string; data: InternshipDocumentPayload };

function formatDate(input: string | null) {
  if (!input) return "-";
  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("pt-BR");
}

function formatEntryStatus(status: "PENDING" | "APPROVED" | "REJECTED") {
  switch (status) {
    case "APPROVED":
      return { label: "Aprovado", variant: "approved" as const };
    case "REJECTED":
      return { label: "Recusado", variant: "denied" as const };
    default:
      return { label: "Pendente", variant: "pending" as const };
  }
}

function InfoRow({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="grid gap-0.5 text-sm">
        <span className="text-xs font-medium text-muted-foreground">
          {label}
        </span>
        <span className="font-medium text-foreground">{value}</span>
      </div>
    </div>
  );
}

function toDateInputValue(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function getSubmissionTriggerLabel(submission: InternshipSubmissionPayload) {
  const kindLabel =
    submission.kind === "EXTENSION" ? "Termo aditivo" : "Termo de compromisso";

  if (submission.status === "APPROVED") {
    const period = `${formatDate(submission.start)} – ${formatDate(submission.end)}`;
    return `${kindLabel} assinado (${period})`;
  }
  const date = formatDate(submission.createdAt);
  if (submission.status === "REJECTED") {
    return `${kindLabel} recusado (${date})`;
  }
  return `${kindLabel} enviado (${date})`;
}

/**
 * Valores iniciais do formulário de aprovação: termo inicial começa vazio;
 * aditivo parte dos dados vigentes do estágio (início travado).
 */
function getSubmissionReviewDefaults(
  submission: InternshipSubmissionPayload,
  internship: AdminInternshipRow,
): ReviewState {
  if (submission.kind === "INITIAL") return EMPTY_REVIEW_STATE;

  return {
    ...EMPTY_REVIEW_STATE,
    company: internship.company ?? "",
    supervisor: internship.supervisor ?? "",
    start: toDateInputValue(internship.start),
    end: toDateInputValue(internship.end),
  };
}

function SubmissionFileHistory({
  files,
}: {
  files: InternshipSubmissionFilePayload[];
}) {
  if (files.length === 0) return null;

  const latestVersion = files.at(-1)?.version;

  return (
    <div className="grid gap-2">
      <span className="flex items-center gap-1.5 text-sm font-medium">
        <History className="h-4 w-4 text-muted-foreground" />
        Versões do arquivo
      </span>
      <ul className="grid gap-1.5">
        {[...files].reverse().map((file) => (
          <li
            key={file.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge
                variant={file.stage === "ADMIN_SIGNED" ? "approved" : "outline"}
              >
                v{file.version}
              </Badge>
              <span className="min-w-0 truncate" title={file.fileName}>
                {file.stage === "ADMIN_SIGNED"
                  ? "Assinado pela coordenação"
                  : file.version === 1
                    ? "Enviado pelo aluno"
                    : "Reenviado pelo aluno"}
              </span>
              <span className="text-xs text-muted-foreground">
                {formatDate(file.createdAt)}
              </span>
              {file.version === latestVersion ? (
                <Badge variant="secondary">Vigente</Badge>
              ) : null}
            </div>
            <a
              href={`/api/files/internship-submission-file/${file.id}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
              title={file.fileName}
            >
              <Download className="h-3.5 w-3.5" />
              Baixar
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

const DOCUMENT_KIND_LABELS: Record<InternshipDocumentPayload["kind"], string> = {
  PARTIAL_REPORT: "Relatório parcial",
  COMPLETION_TERM: "Termo de realização do estágio",
  FINAL_REPORT: "Relatório final",
  TERMINATION_TERM: "Termo de rescisão",
};

function getDocumentTriggerLabel(document: InternshipDocumentPayload) {
  const kindLabel = DOCUMENT_KIND_LABELS[document.kind];
  const date = formatDate(document.createdAt);

  if (document.status === "APPROVED") {
    return `${kindLabel} aprovado (${date})`;
  }
  if (document.status === "REJECTED") {
    return `${kindLabel} recusado (${date})`;
  }
  return `${kindLabel} enviado (${date})`;
}

export function InternshipAdminDialog({
  open,
  onOpenChange,
  internship,
  onReviewSubmission,
  onReviewDocument,
  onFinalize,
  onSetHours,
}: InternshipAdminDialogProps) {
  // Arquivo aberto em tela cheia (no mobile o viewer embutido é pequeno).
  const [expandedFile, setExpandedFile] = React.useState<{
    url: string;
    name?: string;
  } | null>(null);
  const [openEntryId, setOpenEntryId] = React.useState<string | null>(null);
  const [renderedEntryId, setRenderedEntryId] = React.useState<string | null>(
    null,
  );
  const closeTimeoutRef = React.useRef<number | null>(null);
  const [reviewState, setReviewState] =
    React.useState<ReviewState>(EMPTY_REVIEW_STATE);
  const [isSavingReview, setIsSavingReview] = React.useState(false);
  const [isFinalizing, setIsFinalizing] = React.useState(false);
  const [hoursInput, setHoursInput] = React.useState("");
  const [isSavingHours, setIsSavingHours] = React.useState(false);
  const [signedUploadKey, setSignedUploadKey] = React.useState(0);
  const dialogBodyRef = React.useRef<HTMLDivElement>(null);

  const entries = React.useMemo<AccordionEntry[]>(() => {
    if (!internship) return [];
    const submissionEntries: AccordionEntry[] = internship.submissions.map(
      (submission) => ({
        type: "submission",
        id: submission.id,
        createdAt: submission.createdAt,
        data: submission,
      }),
    );
    const documentEntries: AccordionEntry[] = internship.documents.map(
      (document) => ({
        type: "document",
        id: document.id,
        createdAt: document.createdAt,
        data: document,
      }),
    );
    return [...submissionEntries, ...documentEntries].sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
  }, [internship]);

  React.useEffect(() => {
    if (!open) {
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
        closeTimeoutRef.current = null;
      }
      setOpenEntryId(null);
      setRenderedEntryId(null);
      setReviewState(EMPTY_REVIEW_STATE);
    }
  }, [open]);

  React.useEffect(() => {
    setReviewState(EMPTY_REVIEW_STATE);
  }, [internship?.id]);

  // Cada item aberto começa com seu próprio formulário de avaliação.
  React.useEffect(() => {
    const entry = entries.find((item) => item.id === openEntryId);
    setReviewState(
      entry?.type === "submission" && internship
        ? getSubmissionReviewDefaults(entry.data, internship)
        : EMPTY_REVIEW_STATE,
    );
    setSignedUploadKey((prev) => prev + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEntryId]);

  React.useEffect(() => {
    setHoursInput(
      internship?.certificate?.hours != null
        ? String(internship.certificate.hours)
        : "",
    );
  }, [internship?.id, internship?.certificate?.hours]);

  // Keeps the FileViewer (and the two-column split layout) mounted for the
  // whole accordion-close animation instead of yanking it out the instant
  // the trigger is clicked — unmounting it synchronously with the click
  // shrinks the panel's measured height mid-animation, which confuses
  // Radix's animationend-based Presence tracking and used to require a
  // second click to actually finish closing.
  React.useEffect(() => {
    if (openEntryId) {
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
        closeTimeoutRef.current = null;
      }
      setRenderedEntryId(openEntryId);
    } else if (renderedEntryId !== null) {
      closeTimeoutRef.current = window.setTimeout(() => {
        setRenderedEntryId(null);
        closeTimeoutRef.current = null;
      }, 250);
    }

    return () => {
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEntryId]);

  const updateReviewField = <K extends keyof ReviewState>(
    field: K,
    value: ReviewState[K],
  ) => {
    setReviewState((prev) => ({ ...prev, [field]: value }));
  };

  const buildSubmissionPayload = (
    entryId: string,
  ): SubmissionReviewPayload | null => {
    if (reviewState.decision === "deny") {
      return {
        submissionId: entryId,
        decision: "deny",
        commentary: reviewState.commentary.trim(),
      };
    }

    const company = reviewState.company.trim();
    const supervisor = reviewState.supervisor.trim();
    const { start, end, signedFile } = reviewState;

    if (!company || !supervisor || !start || !end) {
      notify.warning(
        "Dados obrigatórios",
        "Preencha empresa, supervisor e o período do estágio.",
      );
      return null;
    }
    if (new Date(end) <= new Date(start)) {
      notify.warning(
        "Período inválido",
        "A data de término deve ser posterior à data de início.",
      );
      return null;
    }
    const entry = entries.find((item) => item.id === entryId);
    if (
      entry?.type === "submission" &&
      entry.data.kind === "EXTENSION" &&
      internship?.end &&
      !isValidExtensionEnd(internship.end, end)
    ) {
      notify.warning(
        "Período inválido",
        `A nova data de término do aditivo deve ser posterior a ${formatRuleDate(internship.end)}.`,
      );
      return null;
    }
    if (!signedFile) {
      notify.warning(
        "Termo assinado obrigatório",
        "Anexe o termo assinado pela coordenação para aprovar.",
      );
      return null;
    }

    return {
      submissionId: entryId,
      decision: "allow",
      company,
      supervisor,
      start,
      end,
      file: signedFile,
    };
  };

  const handleReviewSave = async (entry: AccordionEntry) => {
    if (reviewState.decision === null) {
      notify.warning(
        "Decisão obrigatória",
        "Escolha aprovar ou recusar antes de salvar.",
      );
      return;
    }

    const commentary = reviewState.commentary.trim();

    if (reviewState.decision === "deny" && !commentary) {
      notify.warning(
        "Motivo da recusa obrigatório",
        "Explique ao aluno o motivo da recusa.",
      );
      return;
    }

    const submissionPayload =
      entry.type === "submission" ? buildSubmissionPayload(entry.id) : null;
    if (entry.type === "submission" && !submissionPayload) return;

    setIsSavingReview(true);
    try {
      if (submissionPayload) {
        await onReviewSubmission?.(submissionPayload);
      } else {
        await onReviewDocument?.({
          documentId: entry.id,
          decision: reviewState.decision,
          commentary: commentary || undefined,
        });
      }
      setReviewState(EMPTY_REVIEW_STATE);
      const itemLabel =
        entry.type === "document"
          ? DOCUMENT_KIND_LABELS[entry.data.kind]
          : entry.data.kind === "EXTENSION"
            ? "Termo aditivo"
            : "Termo de compromisso";
      notify.success(
        `${itemLabel} ${reviewState.decision === "allow" ? "aprovado" : "recusado"}`,
        entry.type === "submission" && reviewState.decision === "allow"
          ? "O termo assinado foi enviado ao aluno e o estágio está ativo."
          : undefined,
      );
    } catch (error) {
      notify.error(
        "Não foi possível salvar a avaliação",
        error instanceof Error ? error.message : "Tente novamente em instantes.",
      );
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleFinalize = async (status: "COMPLETED" | "TERMINATED") => {
    const confirmMessage =
      status === "COMPLETED"
        ? "Marcar este estágio como concluído?"
        : "Encerrar este estágio antes do término?";

    if (!window.confirm(confirmMessage)) return;

    setIsFinalizing(true);
    try {
      await onFinalize?.({ status });
      notify.success(
        status === "COMPLETED" ? "Estágio concluído" : "Estágio encerrado",
      );
    } catch (error) {
      notify.error(
        "Não foi possível atualizar o estágio",
        error instanceof Error ? error.message : "Tente novamente em instantes.",
      );
    } finally {
      setIsFinalizing(false);
    }
  };

  const handleSaveHours = async () => {
    const hours = Number(hoursInput);
    if (!Number.isFinite(hours) || !Number.isInteger(hours) || hours < 0) {
      notify.warning(
        "Valor inválido",
        "Informe um número inteiro de horas maior ou igual a zero.",
      );
      return;
    }

    setIsSavingHours(true);
    try {
      await onSetHours?.({ hours });
      notify.success(
        "Horas do estágio salvas",
      );
    } catch (error) {
      notify.error(
        "Não foi possível salvar as horas",
        error instanceof Error ? error.message : "Tente novamente em instantes.",
      );
    } finally {
      setIsSavingHours(false);
    }
  };

  const isFinalized =
    internship?.status === "COMPLETED" || internship?.status === "TERMINATED";
  const allowComplete = canComplete(internship?.end ?? null);
  const allowTerminate = canTerminateEarly(internship?.end ?? null);
  const certificateChecklist = internship
    ? getCertificateChecklist(internship)
    : [];
  const certificateReady = internship ? isCertificateReady(internship) : false;
  // Art. 4º II: o aditivo precisa estender o término vigente.
  const minExtensionEnd = internship?.end
    ? new Date(new Date(internship.end).getTime() + 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10)
    : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
        <div ref={dialogBodyRef} className="relative grid gap-4">
          <DialogHeader>
            <DialogTitle>{internship?.name ?? "Aluno"}</DialogTitle>
            <DialogDescription>
              {internship?.email ?? "-"} ·{" "}
              {internship?.company
                ? `Estágio na empresa ${internship.company}`
                : "Termo aguardando preenchimento e assinatura da coordenação"}
            </DialogDescription>
          </DialogHeader>

          {internship?.status === "ACTIVE" ? (
            <div className="flex flex-wrap gap-2 border-b pb-4">
              <Button
                type="button"
                intent="secondary"
                size="sm"
                disabled={isFinalizing || !allowComplete}
                onClick={() => handleFinalize("COMPLETED")}
              >
                <CheckCircle2 className="h-4 w-4" />
                Marcar como concluído
              </Button>
              <Button
                type="button"
                intent="danger"
                size="sm"
                disabled={isFinalizing || !allowTerminate}
                onClick={() => handleFinalize("TERMINATED")}
              >
                <Ban className="h-4 w-4" />
                Encerrar antecipadamente
              </Button>
              {internship.end ? (
                <p className="w-full text-xs text-muted-foreground">
                  {allowComplete
                    ? `Término previsto em ${formatRuleDate(internship.end)} atingido: o estágio pode ser concluído.`
                    : `Conclusão disponível a partir de ${formatRuleDate(internship.end)}. Antes disso, apenas o encerramento antecipado.`}
                </p>
              ) : null}
            </div>
          ) : null}

          {internship && isFinalized ? (
            <div className="grid gap-2 border-b pb-4">
              <label className="text-sm font-medium">
                Horas complementares concedidas
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  className="min-h-11 sm:min-h-9 w-32"
                  value={hoursInput}
                  onChange={(event) => setHoursInput(event.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  intent="primary"
                  disabled={isSavingHours || !certificateReady}
                  onClick={handleSaveHours}
                  className="min-h-11 sm:min-h-9 gap-2"
                >
                  {isSavingHours ? (
                    <>
                      <Spinner className="h-4 w-4" />
                      Salvando…
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" />
                      Salvar horas
                    </>
                  )}
                </Button>
              </div>
              <ul className="grid gap-1 pt-1">
                {certificateChecklist.map((item) => {
                  const done = item.approved >= item.required;
                  return (
                    <li
                      key={item.kind}
                      className="flex items-center gap-2 text-xs text-muted-foreground"
                    >
                      <CheckCircle2
                        className={cn(
                          "h-3.5 w-3.5 shrink-0",
                          done ? "text-primary" : "opacity-30",
                        )}
                      />
                      {DOCUMENT_KIND_LABELS[item.kind]}
                      {item.required > 1
                        ? ` (${item.approved}/${item.required})`
                        : ""}
                    </li>
                  );
                })}
              </ul>
              {!certificateReady ? (
                <p className="text-xs text-muted-foreground">
                  As horas só podem ser definidas após a aprovação de todos os
                  documentos acima.
                </p>
              ) : null}
            </div>
          ) : null}

          {!internship || entries.length === 0 ? (
            <div className="rounded-lg border p-4 text-sm text-muted-foreground">
              Nenhum envio registrado.
            </div>
          ) : (
            <Accordion
              type="single"
              collapsible
              value={openEntryId ?? ""}
              onValueChange={(value) => setOpenEntryId(value || null)}
            >
              {entries.map((entry) => {
                const status = formatEntryStatus(entry.data.status);
                const isPending = entry.data.status === "PENDING";
                const isOpen = renderedEntryId === entry.id;
                const isDenied = reviewState.decision === "deny";
                const fileUrl =
                  entry.type === "submission"
                    ? `/api/files/internship-submission/${entry.id}`
                    : `/api/files/internship-document/${entry.id}`;
                const fileName =
                  entry.type === "submission"
                    ? (entry.data.files.at(-1)?.fileName ??
                      `${internship?.company ?? ""} - ${entry.data.kind}`)
                    : DOCUMENT_KIND_LABELS[entry.data.kind];

                return (
                  <AccordionItem key={entry.id} value={entry.id}>
                    <AccordionTrigger>
                      <div className="flex w-full flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-medium">
                          {entry.type === "submission"
                            ? getSubmissionTriggerLabel(entry.data)
                            : getDocumentTriggerLabel(entry.data)}
                        </span>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="grid gap-4 pt-2">
                      <div
                        className={cn(
                          "grid gap-4",
                          isOpen &&
                            "lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start lg:gap-3 lg:min-h-104",
                        )}
                      >
                        <div className="grid gap-4">
                          {entry.type === "submission" ? (
                            <>
                              {isPending ? (
                                <>
                                  {entry.data.kind === "EXTENSION" && internship ? (
                                    <div className="grid gap-3 rounded-lg border bg-muted/30 p-3">
                                      <InfoRow
                                        icon={CalendarCheck}
                                        label="Período vigente"
                                        value={`${internship.company ?? "-"} · ${formatDate(internship.start)}–${formatDate(internship.end)}`}
                                      />
                                    </div>
                                  ) : null}

                                  <div className="grid gap-2">
                                    <span className="text-sm font-medium">
                                      Decisão
                                    </span>
                                    <RadioGroup
                                      value={reviewState.decision ?? undefined}
                                      onValueChange={(value) => {
                                        if (value !== "allow" && value !== "deny")
                                          return;
                                        updateReviewField("decision", value);
                                      }}
                                      className="grid grid-cols-2 gap-2 sm:gap-3"
                                    >
                                      <label className="flex min-h-11 sm:min-h-9 items-center gap-2 rounded-md border px-3 py-2 text-sm">
                                        <RadioGroupItem value="allow" />
                                        Assinar e aprovar
                                      </label>
                                      <label className="flex min-h-11 sm:min-h-9 items-center gap-2 rounded-md border px-3 py-2 text-sm">
                                        <RadioGroupItem value="deny" />
                                        Recusar
                                      </label>
                                    </RadioGroup>
                                  </div>

                                  <div
                                    className={cn(
                                      "grid overflow-hidden transition-all duration-300 ease-out",
                                      reviewState.decision === "allow"
                                        ? "grid-rows-[1fr] opacity-100"
                                        : "pointer-events-none grid-rows-[0fr] opacity-0",
                                    )}
                                  >
                                    <div className="min-h-0">
                                      <div className="grid gap-3">
                                        <div className="grid gap-2">
                                          <label className="text-sm font-medium">
                                            Empresa
                                          </label>
                                          <Input
                                            value={reviewState.company}
                                            onChange={(event) =>
                                              updateReviewField(
                                                "company",
                                                event.target.value,
                                              )
                                            }
                                            placeholder="Nome da empresa"
                                          />
                                        </div>
                                        <div className="grid gap-2">
                                          <label className="text-sm font-medium">
                                            Supervisor
                                          </label>
                                          <Input
                                            value={reviewState.supervisor}
                                            onChange={(event) =>
                                              updateReviewField(
                                                "supervisor",
                                                event.target.value,
                                              )
                                            }
                                            placeholder="Nome do supervisor"
                                          />
                                        </div>
                                        <div className="grid gap-3 sm:grid-cols-2">
                                          <div className="grid gap-2">
                                            <label className="text-sm font-medium">
                                              Início
                                            </label>
                                            <Input
                                              type="date"
                                              value={reviewState.start}
                                              disabled={
                                                entry.data.kind === "EXTENSION"
                                              }
                                              onChange={(event) =>
                                                updateReviewField(
                                                  "start",
                                                  event.target.value,
                                                )
                                              }
                                            />
                                          </div>
                                          <div className="grid gap-2">
                                            <label className="text-sm font-medium">
                                              Término
                                            </label>
                                            <Input
                                              type="date"
                                              value={reviewState.end}
                                              min={
                                                entry.data.kind === "EXTENSION"
                                                  ? minExtensionEnd
                                                  : undefined
                                              }
                                              onChange={(event) =>
                                                updateReviewField(
                                                  "end",
                                                  event.target.value,
                                                )
                                              }
                                            />
                                          </div>
                                        </div>
                                        <div className="grid gap-2">
                                          <label className="flex items-center gap-1.5 text-sm font-medium">
                                            <FileSignature className="h-4 w-4 text-muted-foreground" />
                                            Termo assinado pela coordenação
                                          </label>
                                          <UploadInput
                                            key={signedUploadKey}
                                            multiple={false}
                                            accept={uploadAccept}
                                            maxSize={MAX_UPLOAD_SIZE_BYTES}
                                            overlayContainerRef={dialogBodyRef}
                                            onChange={(files) => {
                                              if (files.length > 0) {
                                                updateReviewField(
                                                  "signedFile",
                                                  files[0],
                                                );
                                              }
                                            }}
                                          />
                                          {reviewState.signedFile ? (
                                            <p className="text-xs text-muted-foreground">
                                              Arquivo selecionado:{" "}
                                              {reviewState.signedFile.name}
                                            </p>
                                          ) : null}
                                        </div>
                                      </div>
                                    </div>
                                  </div>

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
                                        <Textarea
                                          disabled={!isDenied}
                                          placeholder="Explique ao aluno o motivo da recusa"
                                          value={reviewState.commentary}
                                          onChange={(event) =>
                                            updateReviewField(
                                              "commentary",
                                              event.target.value,
                                            )
                                          }
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </>
                              ) : (
                                <div className="grid gap-3 rounded-lg border bg-muted/30 p-3">
                                  {entry.data.status === "APPROVED" ? (
                                    <>
                                      <InfoRow
                                        icon={Building2}
                                        label="Empresa"
                                        value={entry.data.company ?? "-"}
                                      />
                                      <InfoRow
                                        icon={User}
                                        label="Supervisor"
                                        value={entry.data.supervisor ?? "-"}
                                      />
                                      <InfoRow
                                        icon={CalendarRange}
                                        label="Período"
                                        value={`${formatDate(entry.data.start)}–${formatDate(entry.data.end)}`}
                                      />
                                    </>
                                  ) : (
                                    <InfoRow
                                      icon={CalendarClock}
                                      label="Enviado em"
                                      value={formatDate(entry.data.createdAt)}
                                    />
                                  )}
                                  {entry.data.status === "REJECTED" &&
                                  entry.data.feedback ? (
                                    <InfoRow
                                      icon={MessageSquareWarning}
                                      label="Justificativa"
                                      value={entry.data.feedback}
                                    />
                                  ) : null}
                                </div>
                              )}

                              <SubmissionFileHistory files={entry.data.files} />
                            </>
                          ) : isPending ? (
                            <>
                              <div className="grid gap-2">
                                <span className="text-sm font-medium">
                                  Decisão
                                </span>
                                <RadioGroup
                                  value={reviewState.decision ?? undefined}
                                  onValueChange={(value) => {
                                    if (value !== "allow" && value !== "deny")
                                      return;
                                    setReviewState((prev) => ({
                                      ...prev,
                                      decision: value,
                                      commentary:
                                        value === "deny" ? prev.commentary : "",
                                    }));
                                  }}
                                  className="grid grid-cols-2 gap-2 sm:gap-3"
                                >
                                  <label className="flex min-h-11 sm:min-h-9 items-center gap-2 rounded-md border px-3 py-2 text-sm">
                                    <RadioGroupItem value="allow" />
                                    Aprovar
                                  </label>
                                  <label className="flex min-h-11 sm:min-h-9 items-center gap-2 rounded-md border px-3 py-2 text-sm">
                                    <RadioGroupItem value="deny" />
                                    Recusar
                                  </label>
                                </RadioGroup>
                              </div>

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
                                    <Textarea
                                      disabled={!isDenied}
                                      placeholder="Explique ao aluno o motivo da recusa"
                                      value={reviewState.commentary}
                                      onChange={(event) =>
                                        setReviewState((prev) => ({
                                          ...prev,
                                          commentary: event.target.value,
                                        }))
                                      }
                                    />
                                  </div>
                                </div>
                              </div>
                            </>
                          ) : entry.data.status === "REJECTED" &&
                            entry.data.feedback ? (
                            <div className="flex items-start gap-2 text-sm text-muted-foreground">
                              <MessageSquareWarning className="mt-0.5 h-4 w-4 shrink-0" />
                              <span>{entry.data.feedback}</span>
                            </div>
                          ) : null}
                        </div>

                        {isOpen ? (
                          <FileViewer
                            fileUrl={fileUrl}
                            fileName={fileName}
                            className="h-80 lg:h-full"
                            onExpand={() =>
                              setExpandedFile({ url: fileUrl, name: fileName })
                            }
                          />
                        ) : null}
                      </div>

                      {isPending ? (
                        <div className="flex w-full justify-end border-t pt-4">
                          <Button
                            type="button"
                            size="sm"
                            intent="primary"
                            disabled={
                              isSavingReview || reviewState.decision === null
                            }
                            onClick={() => handleReviewSave(entry)}
                            className="min-h-11 sm:min-h-9 w-full gap-2 sm:w-auto sm:min-w-32"
                          >
                            {isSavingReview ? (
                              <>
                                <Spinner className="h-4 w-4" />
                                Salvando…
                              </>
                            ) : (
                              <>
                                <Save className="h-4 w-4" />
                                Salvar
                              </>
                            )}
                          </Button>
                        </div>
                      ) : null}
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          )}
          {internship ? <EntityHistory entityType="Internship" entityId={internship.id} /> : null}
        </div>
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
