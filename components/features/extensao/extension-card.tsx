"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Card } from "@/components/ds/card";
import { Button } from "@/components/ds/button";
import { notify } from "@/components/ds/feedback/notification";
import { ExtensionProjectFormDialog } from "@/components/features/extensao/extension-project-form-dialog";
import { ExtensionCertificateUploadDialog } from "@/components/features/extensao/extension-certificate-upload-dialog";
import { PageHeader } from "@/components/layout/page";
import { OnboardingButton } from "@/components/shared/onboarding/onboarding-button";
import { OnboardingDialog } from "@/components/shared/onboarding/onboarding-dialog";
import { useOnboarding } from "@/components/shared/onboarding/use-onboarding";
import { studentExtensaoOnboarding } from "@/components/features/extensao/extension-onboarding";
import { useHourLimits } from "@/components/shared/hour-limits/use-hour-limits";
import { HoursMeterSummary } from "@/components/ds/data/hours-meter";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { getStudentExtensionsAction } from "@/app/actions/student/extensions";
import { unwrap } from "@/lib/action-result";

export type ExtensionCertificatePayload = {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  hours: number | null;
  feedback: string | null;
  createdAt: string;
};

export type ExtensionProjectPayload = {
  id: string;
  title: string;
  coordinatorName: string;
  coordinatorEmail: string;
  coordinatorInstitution: string;
  workPlan: string;
  status: "PENDING" | "ACTIVE" | "REJECTED" | "COMPLETED";
  feedback: string | null;
  createdAt: string;
  updatedAt: string;
  certificate: ExtensionCertificatePayload | null;
};

type ExtensionCardProps = {
  title?: string;
  className?: string;
};

type FormDialogState =
  | { mode: "create" }
  | { mode: "edit"; project: ExtensionProjectPayload };

async function fetchProjects(): Promise<{
  projects: ExtensionProjectPayload[];
  limit: number;
}> {
  return unwrap(await getStudentExtensionsAction());
}

const EXTENSION_PROJECTS_QUERY_KEY = ["extension-projects"] as const;

function formatDate(input: string) {
  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("pt-BR");
}

function formatStatus(status: ExtensionProjectPayload["status"]) {
  switch (status) {
    case "PENDING":
      return { label: "Pendente", variant: "pending" as const };
    case "ACTIVE":
      return { label: "Ativo", variant: "active" as const };
    case "REJECTED":
      return { label: "Recusado", variant: "denied" as const };
    case "COMPLETED":
      return { label: "Concluído", variant: "secondary" as const };
  }
}

function formatCertificateStatus(
  status: ExtensionCertificatePayload["status"],
) {
  switch (status) {
    case "APPROVED":
      return { label: "Certificado aprovado", variant: "approved" as const };
    case "REJECTED":
      return { label: "Certificado recusado", variant: "denied" as const };
    default:
      return { label: "Certificado em análise", variant: "pending" as const };
  }
}

function ProjectCard({
  project,
  onEdit,
  onUploadCertificate,
}: {
  project: ExtensionProjectPayload;
  onEdit: () => void;
  onUploadCertificate: () => void;
}) {
  const status = formatStatus(project.status);
  const canUploadCertificate =
    project.status === "ACTIVE" &&
    (!project.certificate || project.certificate.status === "REJECTED");

  return (
    <div className="grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="truncate text-sm font-medium text-foreground">
            {project.title}
          </h3>
          <p className="text-xs text-muted-foreground">
            Coordenador: {project.coordinatorName} ({project.coordinatorEmail}
            ) · {project.coordinatorInstitution}
          </p>
        </div>
        {project.status === "REJECTED" ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant={status.variant}>{status.label}</Badge>
            </TooltipTrigger>
            <TooltipContent>
              {project.feedback?.trim() || "Nenhuma justificativa informada."}
            </TooltipContent>
          </Tooltip>
        ) : (
          <Badge variant={status.variant}>{status.label}</Badge>
        )}
      </div>

      {project.status === "REJECTED" ? (
        <div>
          <Button intent="secondary" size="sm" onClick={onEdit}>
            Corrigir e reenviar
          </Button>
        </div>
      ) : null}

      {canUploadCertificate ? (
        <div>
          <Button intent="secondary" size="sm" onClick={onUploadCertificate}>
            Enviar certificado
          </Button>
        </div>
      ) : null}

      {project.certificate && project.status !== "REJECTED" ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {project.certificate.status === "REJECTED" ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="denied">
                  {formatCertificateStatus(project.certificate.status).label}
                </Badge>
              </TooltipTrigger>
              <TooltipContent>
                {project.certificate.feedback?.trim() ||
                  "Nenhuma justificativa informada."}
              </TooltipContent>
            </Tooltip>
          ) : (
            <Badge
              variant={formatCertificateStatus(project.certificate.status).variant}
            >
              {formatCertificateStatus(project.certificate.status).label}
            </Badge>
          )}
          {project.certificate.status === "APPROVED" &&
          project.certificate.hours != null ? (
            <span>{project.certificate.hours}h concedidas</span>
          ) : (
            <span>{formatDate(project.certificate.createdAt)}</span>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ExtensionCard({
  title = "Extensão",
  className,
}: ExtensionCardProps) {
  const queryClient = useQueryClient();
  const queryKey = EXTENSION_PROJECTS_QUERY_KEY;
  const hasShownLoadErrorRef = React.useRef(false);

  const [formDialog, setFormDialog] = React.useState<FormDialogState | null>(
    null,
  );
  const [certificateDialogProject, setCertificateDialogProject] =
    React.useState<ExtensionProjectPayload | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: fetchProjects,
  });
  const projects = data?.projects;
  const approvedHours = React.useMemo(
    () =>
      (projects ?? []).reduce(
        (total, project) =>
          project.certificate?.status === "APPROVED"
            ? total + (project.certificate.hours ?? 0)
            : total,
        0,
      ),
    [projects],
  );

  React.useEffect(() => {
    if (!isError) {
      hasShownLoadErrorRef.current = false;
      return;
    }

    if (hasShownLoadErrorRef.current) return;
    notify.error(
      "Não foi possível carregar seus projetos",
      "Tente novamente em instantes.",
    );
    hasShownLoadErrorRef.current = true;
  }, [isError]);

  const handleSuccess = React.useCallback(() => {
    queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const onboardingContent = studentExtensaoOnboarding(useHourLimits());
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
        description="Cadastre seus projetos de extensão para validação da coordenação."
        help={<OnboardingButton onClick={() => onboarding.setOpen(true)} />}
        actions={
          <Button
            intent="primary"
            className="gap-2"
            onClick={() => setFormDialog({ mode: "create" })}
          >
            <Plus className="h-4 w-4" />
            Novo projeto
          </Button>
        }
      />

      {/* Só aparece depois da primeira aprovação. */}
      {data && approvedHours > 0 && (
        <Card className={className}>
          <Card.Content>
            <HoursMeterSummary approved={approvedHours} limit={data.limit} />
          </Card.Content>
        </Card>
      )}

      <Card>
        <Card.Header>
          <Card.Title>Seus projetos</Card.Title>
        </Card.Header>
        <Card.Content>
        {isLoading ? (
          <div className="grid gap-3" aria-busy="true" aria-label="Carregando projetos">
            {Array.from({ length: 2 }, (_, index) => (
              <div key={index} className="grid gap-3 rounded-lg border p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex w-full flex-col gap-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-5/6" />
                  </div>
                  <Skeleton className="h-5 w-20 shrink-0 rounded-sm" />
                </div>
                <Skeleton className="h-8 w-40" />
              </div>
            ))}
          </div>
        ) : !projects || projects.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-lg border bg-muted/30 p-6 text-center">
            <p className="text-sm font-medium text-foreground">
              Nenhum projeto de extensão cadastrado
            </p>
            <p className="text-xs text-muted-foreground">
              Cadastre seu primeiro projeto em &quot;Novo projeto&quot;.
            </p>
          </div>
        ) : (
          <div className="stagger-children grid gap-3">
            {projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onEdit={() => setFormDialog({ mode: "edit", project })}
                onUploadCertificate={() => setCertificateDialogProject(project)}
              />
            ))}
          </div>
        )}
        </Card.Content>
      </Card>

      <ExtensionProjectFormDialog
        open={formDialog !== null}
        onOpenChange={(open) => {
          if (!open) setFormDialog(null);
        }}
        mode={formDialog?.mode ?? "create"}
        project={formDialog?.mode === "edit" ? formDialog.project : null}
        onSuccess={handleSuccess}
      />

      {certificateDialogProject ? (
        <ExtensionCertificateUploadDialog
          open={certificateDialogProject !== null}
          onOpenChange={(open) => {
            if (!open) setCertificateDialogProject(null);
          }}
          projectId={certificateDialogProject.id}
          projectTitle={certificateDialogProject.title}
          onSuccess={handleSuccess}
        />
      ) : null}
    </>
  );
}
