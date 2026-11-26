"use client";

import * as React from "react";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { parseAsInteger, parseAsString, useQueryState } from "nuqs";
import { Search } from "lucide-react";
import { Card } from "@/components/ds/card";
import { Toolbar } from "@/components/ds/data/toolbar";
import { PageHeader } from "@/components/layout/page";
import { OnboardingButton } from "@/components/shared/onboarding/onboarding-button";
import { OnboardingDialog } from "@/components/shared/onboarding/onboarding-dialog";
import { useOnboarding } from "@/components/shared/onboarding/use-onboarding";
import { adminEstagioOnboarding } from "@/components/features/estagio/internship-onboarding";
import { useHourLimits } from "@/components/shared/hour-limits/use-hour-limits";
import { notify } from "@/components/ds/feedback/notification";
import {
  InternshipAdminDialog,
  type AdminInternshipRow,
  type SubmissionReviewPayload,
} from "@/components/features/estagio/internship-admin-dialog";
import {
  PaginationControls,
  useAutoPageSize,
} from "@/components/ds/data/table-pagination";
import { TableLoadingSkeleton } from "@/components/ds/data/table-loading-skeleton";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  finalizeInternshipAction,
  getAdminInternshipsAction,
  reviewInternshipDocumentAction,
  reviewInternshipSubmissionAction,
  setInternshipHoursAction,
} from "@/app/actions/admin/internships";
import { unwrap } from "@/lib/action-result";
import { cn } from "@/lib/utils";

type InternshipAdminCardProps = {
  title?: string;
  className?: string;
};

type InternshipPaginationMeta = {
  totalItems: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
};

type InternshipListResponse = {
  students: AdminInternshipRow[];
  meta: InternshipPaginationMeta;
};

async function fetchInternships(
  search: string,
  page: number,
  pageSize: number,
): Promise<InternshipListResponse> {
  return unwrap(
    await getAdminInternshipsAction({ q: search.trim(), page, pageSize }),
  );
}

function formatStatus(status: AdminInternshipRow["status"]) {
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

export function InternshipAdminCard({
  title = "Estágios",
  className,
}: InternshipAdminCardProps) {
  const [pageSize, setPageSize] = React.useState(10);
  const queryClient = useQueryClient();
  const [selectedInternship, setSelectedInternship] =
    React.useState<AdminInternshipRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = React.useState(false);
  const tableViewportRef = React.useRef<HTMLDivElement>(
    null,
  ) as React.RefObject<HTMLDivElement>;
  const [searchValue, setSearchValue] = useQueryState(
    "estagio_q",
    parseAsString.withDefault(""),
  );
  const [currentPage, setCurrentPage] = useQueryState(
    "estagio_page",
    parseAsInteger.withDefault(1),
  );
  const [draftSearchValue, setDraftSearchValue] = React.useState(searchValue);
  const hasShownLoadErrorRef = React.useRef(false);

  React.useEffect(() => {
    setDraftSearchValue(searchValue);
  }, [searchValue]);

  const queryKey = React.useMemo(
    () => ["admin-internships", searchValue.trim(), currentPage, pageSize],
    [searchValue, currentPage, pageSize],
  );

  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () =>
      fetchInternships(searchValue, currentPage, pageSize),
    placeholderData: keepPreviousData,
  });

  const showLoadingSkeleton = isLoading && !data;

  const students = React.useMemo(
    () => (data?.students ?? []) as AdminInternshipRow[],
    [data?.students],
  );

  useAutoPageSize({
    tableViewportRef,
    setPageSize,
    dependencies: [students.length, isLoading, searchValue, currentPage],
  });

  const meta = data?.meta;
  const totalPages = Math.max(1, meta?.totalPages ?? 1);

  React.useEffect(() => {
    if (!isError) {
      hasShownLoadErrorRef.current = false;
      return;
    }

    if (hasShownLoadErrorRef.current) return;
    notify.error(
      "Não foi possível carregar os estágios",
      "Tente novamente em instantes.",
    );
    hasShownLoadErrorRef.current = true;
  }, [isError]);

  const refreshAfterMutation = React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey });
    await queryClient.invalidateQueries({
      queryKey: ["admin-notification-counts"],
    });
  }, [queryClient, queryKey]);

  const handleReviewSubmission = async (payload: SubmissionReviewPayload) => {
    const formData = new FormData();
    formData.append("decision", payload.decision);
    if (payload.decision === "allow") {
      formData.append("company", payload.company);
      formData.append("supervisor", payload.supervisor);
      formData.append("start", payload.start);
      formData.append("end", payload.end);
      formData.append("file", payload.file);
    } else {
      formData.append("commentary", payload.commentary);
    }

    const internship = unwrap(
      await reviewInternshipSubmissionAction(payload.submissionId, formData),
    );
    setSelectedInternship(internship);
    await refreshAfterMutation();
  };

  const handleReviewDocument = async (payload: {
    documentId: string;
    decision: "allow" | "deny";
    commentary?: string;
  }) => {
    if (!selectedInternship) return;

    const internship = unwrap(
      await reviewInternshipDocumentAction(
        selectedInternship.id,
        payload.documentId,
        { decision: payload.decision, commentary: payload.commentary },
      ),
    );
    setSelectedInternship(internship);
    await refreshAfterMutation();
  };

  const handleSetHours = async (payload: { hours: number }) => {
    if (!selectedInternship) return;

    const internship = unwrap(
      await setInternshipHoursAction(selectedInternship.id, {
        hours: payload.hours,
      }),
    );
    setSelectedInternship(internship);
    await refreshAfterMutation();
  };

  const handleFinalize = async (payload: {
    status: "COMPLETED" | "TERMINATED";
  }) => {
    if (!selectedInternship) return;

    const internship = unwrap(
      await finalizeInternshipAction(selectedInternship.id, {
        status: payload.status,
      }),
    );
    setSelectedInternship(internship);
    await refreshAfterMutation();
  };

  const openInternshipDialog = (internship: AdminInternshipRow) => {
    setSelectedInternship(internship);
    setIsDialogOpen(true);
  };

  const onboardingContent = adminEstagioOnboarding(useHourLimits());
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
        description={
          meta
            ? `${meta.totalItems} estágio${meta.totalItems === 1 ? "" : "s"} cadastrado${meta.totalItems === 1 ? "" : "s"}`
            : "Acompanhe os termos, aditivos e documentos dos estágios."
        }
      />

      <Toolbar
        start={
          <form
            className="relative w-full"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              setSearchValue(draftSearchValue, { history: "replace" });
              setCurrentPage(1, { history: "replace" });
            }}
          >
            <Input
              value={draftSearchValue}
              onChange={(event) => setDraftSearchValue(event.target.value)}
              placeholder="Buscar por nome ou e-mail"
              aria-label="Buscar aluno"
              className="pr-10"
            />
            <button
              type="submit"
              aria-label="Buscar"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <Search className="h-4 w-4" />
            </button>
          </form>
        }
      />

      <Card className={cn("min-h-0 flex-1", className)}>
      <Card.Content className="flex min-h-0 flex-1 flex-col gap-4">
        {isError && (
          <div className="text-sm text-muted-foreground">
            Tente novamente em instantes.
          </div>
        )}

        <div ref={tableViewportRef} className="min-h-0 flex-1 overflow-y-auto">
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[35%]">Aluno</TableHead>
                <TableHead className="hidden sm:table-cell w-[30%] text-left">
                  E-mail
                </TableHead>
                <TableHead className="w-[15%] text-center">Status</TableHead>
                <TableHead className="w-[20%] text-left">Empresa</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="stagger-children">
              {showLoadingSkeleton ? (
                <TableLoadingSkeleton rows={6} columns={4} hiddenOnMobile={[1]} />
              ) : !isError && students.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    Nenhum estágio cadastrado.
                  </TableCell>
                </TableRow>
              ) : (
                students.map((student) => {
                  const status = formatStatus(student.status);

                  return (
                    <TableRow
                      key={student.id}
                      className="cursor-pointer"
                      tabIndex={0}
                      onClick={() => openInternshipDialog(student)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openInternshipDialog(student);
                        }
                      }}
                    >
                      <TableCell className="w-[35%] truncate font-medium">
                        {student.name ?? "-"}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell w-[30%] truncate text-left">
                        {student.email}
                      </TableCell>
                      <TableCell className="w-[15%] text-center">
                        <div className="flex justify-center">
                          <Badge variant={status.variant}>
                            {status.label}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="w-[20%] truncate text-left">
                        {student.company ?? "-"}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        <PaginationControls
          currentPage={currentPage}
          totalPages={totalPages}
          isLoading={isLoading}
          onPageChange={(page) => setCurrentPage(page, { history: "replace" })}
        />

        <InternshipAdminDialog
          open={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          internship={selectedInternship}
          onReviewSubmission={handleReviewSubmission}
          onReviewDocument={handleReviewDocument}
          onFinalize={handleFinalize}
          onSetHours={handleSetHours}
        />
      </Card.Content>
      </Card>
    </>
  );
}
