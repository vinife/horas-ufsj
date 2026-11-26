"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, FileSignature } from "lucide-react";
import { Card } from "@/components/ds/card";
import { PageHeader } from "@/components/layout/page";
import { OnboardingButton } from "@/components/shared/onboarding/onboarding-button";
import { OnboardingDialog } from "@/components/shared/onboarding/onboarding-dialog";
import { useOnboarding } from "@/components/shared/onboarding/use-onboarding";
import { studentEstagioOnboarding } from "@/components/features/estagio/internship-onboarding";
import { useHourLimits } from "@/components/shared/hour-limits/use-hour-limits";
import { Button } from "@/components/ds/button";
import { notify } from "@/components/ds/feedback/notification";
import { InternshipFormDialog } from "@/components/features/estagio/internship-form-dialog";
import {
  InternshipDocumentUploadDialog,
  type InternshipDocumentKind,
} from "@/components/features/estagio/internship-document-upload-dialog";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Spinner } from "@/components/ui/spinner";
import {
  formatRuleDate,
  getCertificateChecklist,
  getEligibleDocumentKinds as getEligibleDocumentKindsByRules,
  getExtensionWindow,
  getNextPartialReportDate,
  isWithinExtensionWindow,
} from "@/lib/internship/rules";
import { getStudentInternshipAction } from "@/app/actions/student/internship";
import { unwrap } from "@/lib/action-result";
import { cn } from "@/lib/utils";

export type InternshipSubmissionFilePayload = {
  id: string;
  version: number;
  stage: "STUDENT_SUBMITTED" | "ADMIN_SIGNED";
  fileName: string;
  createdAt: string;
};

export type InternshipSubmissionPayload = {
  id: string;
  kind: "INITIAL" | "EXTENSION";
  company: string | null;
  supervisor: string | null;
  start: string | null;
  end: string | null;
  fileUrl: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  feedback: string | null;
  createdAt: string;
  files: InternshipSubmissionFilePayload[];
};

export type InternshipDocumentPayload = {
  id: string;
  kind: InternshipDocumentKind;
  status: "PENDING" | "APPROVED" | "REJECTED";
  feedback: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export type InternshipPayload = {
  id: string;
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

const DOCUMENT_KIND_ORDER: InternshipDocumentKind[] = [
  "PARTIAL_REPORT",
  "COMPLETION_TERM",
  "FINAL_REPORT",
  "TERMINATION_TERM",
];

const DOCUMENT_KIND_LABELS: Record<InternshipDocumentKind, string> = {
  PARTIAL_REPORT: "Relatório parcial",
  COMPLETION_TERM: "Termo de realização do estágio",
  FINAL_REPORT: "Relatório final",
  TERMINATION_TERM: "Termo de rescisão",
};

const DOCUMENT_KIND_GROUP_LABELS: Record<InternshipDocumentKind, string> = {
  PARTIAL_REPORT: "Relatórios parciais",
  COMPLETION_TERM: "Termo de realização",
  FINAL_REPORT: "Relatório final",
  TERMINATION_TERM: "Termo de rescisão",
};

const DOCUMENT_KIND_ACTION_LABELS: Record<InternshipDocumentKind, string> = {
  PARTIAL_REPORT: "Enviar relatório parcial",
  COMPLETION_TERM: "Enviar termo de realização",
  FINAL_REPORT: "Enviar relatório final",
  TERMINATION_TERM: "Enviar termo de rescisão",
};

function getEligibleDocumentKinds(
  internship: InternshipPayload,
): InternshipDocumentKind[] {
  const eligible = getEligibleDocumentKindsByRules(internship);
  return DOCUMENT_KIND_ORDER.filter((kind) => eligible.includes(kind));
}

type InternshipCardProps = {
  title?: string;
  className?: string;
};

type FormDialogMode = "create" | "edit" | "extend";

async function fetchInternship(): Promise<InternshipPayload | null> {
  return unwrap(await getStudentInternshipAction()).internship;
}

const INTERNSHIP_QUERY_KEY = ["internship"] as const;

function formatDate(input: string | null) {
  if (!input) return "-";
  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("pt-BR");
}

/** Link para a versão vigente da submissão (a assinada, após aprovação). */
function SignedTermLink({
  submission,
  label,
}: {
  submission: InternshipSubmissionPayload;
  label: string;
}) {
  const signedFile = submission.files.findLast(
    (file) => file.stage === "ADMIN_SIGNED",
  );
  if (submission.status !== "APPROVED" || !signedFile) return null;

  return (
    <a
      href={`/api/files/internship-submission-file/${signedFile.id}`}
      className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
      title={signedFile.fileName}
    >
      <FileSignature className="h-4 w-4" />
      {label}
    </a>
  );
}

function ExtensionSubitems({
  submissions,
}: {
  submissions: InternshipSubmissionPayload[];
}) {
  const extensions = submissions.filter((s) => s.kind === "EXTENSION");
  const approvedExtensions = extensions.filter((s) => s.status === "APPROVED");
  const latestExtension = extensions.at(-1) ?? null;
  const showLatestExtension =
    latestExtension !== null && latestExtension.status !== "APPROVED";

  if (approvedExtensions.length === 0 && !showLatestExtension) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <h3 className="text-sm font-medium text-foreground">Aditivos</h3>
      {approvedExtensions.map((submission) => (
        <div
          key={submission.id}
          className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
        >
          <Badge variant="approved">Aditivo aprovado</Badge>
          <span>
            {formatDate(submission.start)} – {formatDate(submission.end)}
          </span>
          <SignedTermLink submission={submission} label="Ver aditivo assinado" />
        </div>
      ))}

      {showLatestExtension && latestExtension ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {latestExtension.status === "REJECTED" ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="denied">Aditivo recusado</Badge>
              </TooltipTrigger>
              <TooltipContent>
                {latestExtension.feedback?.trim() ||
                  "Nenhuma justificativa informada."}
              </TooltipContent>
            </Tooltip>
          ) : (
            <Badge variant="pending">Aditivo em análise</Badge>
          )}
          <span>
            {latestExtension.status === "PENDING"
              ? "Aguardando assinatura da coordenação"
              : `Enviado em ${formatDate(latestExtension.createdAt)}`}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function DocumentSubitems({
  documents,
}: {
  documents: InternshipDocumentPayload[];
}) {
  const groups = DOCUMENT_KIND_ORDER.map((kind) => ({
    kind,
    items: documents.filter((document) => document.kind === kind),
  })).filter((group) => group.items.length > 0);

  if (groups.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <div key={group.kind} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-foreground">
            {DOCUMENT_KIND_GROUP_LABELS[group.kind]}
          </h3>
          {group.items.map((document) => (
            <div
              key={document.id}
              className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
            >
              {document.status === "REJECTED" ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="denied">Recusado</Badge>
                  </TooltipTrigger>
                  <TooltipContent>
                    {document.feedback?.trim() ||
                      "Nenhuma justificativa informada."}
                  </TooltipContent>
                </Tooltip>
              ) : document.status === "APPROVED" ? (
                <Badge variant="approved">Aprovado</Badge>
              ) : (
                <Badge variant="pending">Pendente</Badge>
              )}
              <span>{formatDate(document.createdAt)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Art. 5º II: documentos exigidos para a emissão do certificado. */
function CertificateChecklist({ internship }: { internship: InternshipPayload }) {
  const items = getCertificateChecklist(internship);
  const nextPartialReportDate =
    internship.status === "ACTIVE" || internship.status === "PENDING"
      ? getNextPartialReportDate(internship)
      : null;

  return (
    <Card>
      <Card.Header>
        <Card.Title>Para receber o certificado</Card.Title>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {items.map((item) => {
          const done = item.approved >= item.required;
          const Icon = done ? CheckCircle2 : Circle;
          return (
            <li
              key={item.kind}
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0",
                  done ? "text-primary" : "text-muted-foreground",
                )}
              />
              <span>
                {DOCUMENT_KIND_LABELS[item.kind]}
                {item.required > 1
                  ? ` (${item.approved}/${item.required} aprovados)`
                  : done
                    ? " aprovado"
                    : ""}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        Um relatório parcial a cada 6 meses de estágio. O termo de realização e
        o relatório final são enviados após o término ou encerramento
        antecipado{internship.status === "TERMINATED"
          ? ", junto com o termo de rescisão"
          : ""}
        .
        {nextPartialReportDate
          ? ` Próximo relatório parcial a partir de ${formatRuleDate(nextPartialReportDate)}.`
          : ""}
      </p>
      </Card.Content>
    </Card>
  );
}

/** Art. 4º I: o aditivo é enviado entre 4 e 2 semanas antes do término. */
function getExtensionWindowHint(end: string | null) {
  if (!end) return null;
  const { opensAt, closesAt } = getExtensionWindow(end);
  return `Aditivo disponível de ${formatRuleDate(opensAt)} a ${formatRuleDate(closesAt)}`;
}

function formatStatus(status: InternshipPayload["status"]) {
  switch (status) {
    case "PENDING":
      return { label: "Pendente", variant: "pending" as const };
    case "ACTIVE":
      return { label: "Ativo", variant: "active" as const };
    case "REJECTED":
      return { label: "Recusado", variant: "denied" as const };
    case "COMPLETED":
      return { label: "Concluído", variant: "secondary" as const };
    case "TERMINATED":
      return { label: "Encerrado", variant: "outline" as const };
  }
}

export function InternshipCard({
  title = "Estágio",
  className,
}: InternshipCardProps) {
  const queryClient = useQueryClient();
  const queryKey = INTERNSHIP_QUERY_KEY;
  const hasShownLoadErrorRef = React.useRef(false);

  const [isDialogOpen, setIsDialogOpen] = React.useState(false);
  const [dialogMode, setDialogMode] = React.useState<FormDialogMode>("create");
  const [documentDialogKind, setDocumentDialogKind] =
    React.useState<InternshipDocumentKind | null>(null);

  const { data: internship, isLoading, isError } = useQuery({
    queryKey,
    queryFn: fetchInternship,
  });

  React.useEffect(() => {
    if (!isError) {
      hasShownLoadErrorRef.current = false;
      return;
    }

    if (hasShownLoadErrorRef.current) return;
    notify.error(
      "Não foi possível carregar seu estágio",
      "Tente novamente em instantes.",
    );
    hasShownLoadErrorRef.current = true;
  }, [isError]);

  const openDialog = (mode: FormDialogMode) => {
    setDialogMode(mode);
    setIsDialogOpen(true);
  };

  const handleSuccess = React.useCallback(() => {
    queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const status = internship ? formatStatus(internship.status) : null;
  const initialSubmission =
    internship?.submissions.find((submission) => submission.kind === "INITIAL") ??
    null;
  const eligibleDocumentKinds = internship
    ? getEligibleDocumentKinds(internship)
    : [];
  const canRequestExtension =
    internship?.status === "ACTIVE" && isWithinExtensionWindow(internship.end);
  const hasStarted =
    internship !== null &&
    internship !== undefined &&
    internship.start !== null &&
    internship.status !== "REJECTED";

  const onboardingContent = studentEstagioOnboarding(useHourLimits());
  const onboarding = useOnboarding(onboardingContent.key);

  return (
    <>
      <OnboardingDialog
        open={onboarding.open}
        onOpenChange={onboarding.setOpen}
        content={onboardingContent}
      />

      <PageHeader
        title={title}
        help={<OnboardingButton onClick={() => onboarding.setOpen(true)} />}
        description="Envie o termo do seu estágio. A coordenação preenche os dados, assina e devolve o termo para dar início ao estágio."
      />

      <Card className={className}>
        <Card.Header>
          <Card.Title>Seu estágio</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
        {isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Spinner className="size-5 text-muted-foreground" />
          </div>
        ) : !internship ? (
          <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed p-6 text-center">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-foreground">
                Nenhum estágio cadastrado
              </p>
              <p className="text-xs text-muted-foreground">
                Envie o termo de compromisso para que a coordenação assine e
                inicie o estágio.
              </p>
            </div>
            <Button intent="primary" onClick={() => openDialog("create")}>
              Enviar termo de compromisso
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate font-medium text-foreground">
                  {internship.company
                    ? `Estágio na empresa ${internship.company}`
                    : "Termo de compromisso enviado"}
                </p>
                {status ? (
                  internship.status === "REJECTED" ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </TooltipTrigger>
                      <TooltipContent>
                        {internship.feedback?.trim() ||
                          "Nenhuma justificativa informada."}
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    <Badge variant={status.variant}>{status.label}</Badge>
                  )
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground">
                {internship.company
                  ? `${formatDate(internship.start)} – ${formatDate(internship.end)} · ${internship.supervisor ?? "-"}`
                  : internship.status === "REJECTED"
                    ? "Corrija o termo e reenvie para nova análise."
                    : "Aguardando a coordenação preencher os dados e assinar o termo."}
              </p>
              {initialSubmission ? (
                <SignedTermLink
                  submission={initialSubmission}
                  label="Ver termo de compromisso assinado"
                />
              ) : null}
            </div>

            {internship.status === "ACTIVE" ? (
              <div className="flex flex-col items-stretch gap-1 sm:items-end">
                <Button
                  intent="secondary"
                  disabled={!canRequestExtension}
                  onClick={() => openDialog("extend")}
                >
                  Solicitar aditivo
                </Button>
                {getExtensionWindowHint(internship.end) ? (
                  <p className="text-xs text-muted-foreground sm:text-right">
                    {getExtensionWindowHint(internship.end)}
                  </p>
                ) : null}
              </div>
            ) : internship.status === "REJECTED" ? (
              <Button intent="secondary" onClick={() => openDialog("edit")}>
                Corrigir e reenviar
              </Button>
            ) : null}
          </div>
        )}

        {internship ? (
          <ExtensionSubitems submissions={internship.submissions} />
        ) : null}
        </Card.Content>
      </Card>

      {internship &&
      (eligibleDocumentKinds.length > 0 || internship.documents.length > 0) ? (
        <Card>
          <Card.Header>
            <Card.Title>Documentos</Card.Title>
            <Card.Description>
              Relatórios e termos enviados durante o estágio.
            </Card.Description>
          </Card.Header>
          <Card.Content className="flex flex-col gap-4">
        {eligibleDocumentKinds.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {eligibleDocumentKinds.map((kind) => (
              <Button
                key={kind}
                intent="secondary"
                size="sm"
                onClick={() => setDocumentDialogKind(kind)}
              >
                {DOCUMENT_KIND_ACTION_LABELS[kind]}
              </Button>
            ))}
          </div>
        ) : null}

        <DocumentSubitems documents={internship.documents} />
          </Card.Content>
        </Card>
      ) : null}

      {internship && hasStarted ? (
        <CertificateChecklist internship={internship} />
      ) : null}

      <InternshipFormDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        mode={dialogMode}
        onSuccess={handleSuccess}
      />

      {documentDialogKind ? (
        <InternshipDocumentUploadDialog
          open={documentDialogKind !== null}
          onOpenChange={(open) => {
            if (!open) setDocumentDialogKind(null);
          }}
          kind={documentDialogKind}
          kindLabel={DOCUMENT_KIND_LABELS[documentDialogKind]}
          onSuccess={handleSuccess}
        />
      ) : null}
    </>
  );
}
