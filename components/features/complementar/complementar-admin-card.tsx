"use client";

import * as React from "react";
import type { ComplementarHourType } from "@prisma/client";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { parseAsInteger, parseAsString, useQueryState } from "nuqs";
import { ChevronDown, ChevronUp, Search } from "lucide-react";
import { Card } from "@/components/ds/card";
import { SegmentedControl } from "@/components/ds/data/segmented-control";
import { Toolbar } from "@/components/ds/data/toolbar";
import { PageHeader } from "@/components/layout/page";
import { OnboardingButton } from "@/components/shared/onboarding/onboarding-button";
import { OnboardingDialog } from "@/components/shared/onboarding/onboarding-dialog";
import { useOnboarding } from "@/components/shared/onboarding/use-onboarding";
import { adminComplementarOnboarding } from "@/components/features/complementar/complementar-onboarding";
import { useHourLimits } from "@/components/shared/hour-limits/use-hour-limits";
import { DeadlineIndicator } from "@/components/ds/feedback/deadline-indicator";
import { AdminDialog, type StudentReview } from "@/components/features/complementar/complementar-admin-dialog";
import { notify } from "@/components/ds/feedback/notification";
import { StatusBadge } from "@/components/ds/badges/status-badge";
import {
  PaginationControls,
  useAutoPageSize,
} from "@/components/ds/data/table-pagination";
import { TableLoadingSkeleton } from "@/components/ds/data/table-loading-skeleton";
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
  getAdminUploadsAction,
  reviewCertificateAction,
} from "@/app/actions/admin/uploads";
import { unwrap } from "@/lib/action-result";
import { cn } from "@/lib/utils";

type SortBy = "deadline" | "name" | "email";
type SortDir = "asc" | "desc";
type StatusFilter = "pending" | "reviewed" | "all";

const STATUS_FILTER_OPTIONS = [
  { value: "pending", label: "Pendentes" },
  { value: "reviewed", label: "Avaliados" },
  { value: "all", label: "Todos" },
] as const satisfies readonly { value: StatusFilter; label: string }[];

const STATUS_FILTER_DESCRIPTION: Record<StatusFilter, string> = {
  pending: "com certificados pendentes",
  reviewed: "com certificados avaliados",
  all: "com certificados enviados",
};

type DeadlineInfo = {
  deadlineDate: string;
  daysRemaining: number;
  isOverdue: boolean;
};

type StudentDeadline =
  | ({ hasPending: true } & DeadlineInfo)
  | { hasPending: false };

type StudentReviewRow = StudentReview & {
  status: "PENDENTE" | "APROVADO" | "REJEITADO";
  deadline: StudentDeadline;
};

type AdminCardProps = {
  title?: string;
  uploadType: "complementar" | "extensao";
  className?: string;
  onApprove?: (id: string) => void | Promise<void>;
  onReject?: (id: string) => void | Promise<void>;
};

type AdminPaginationMeta = {
  totalItems: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
};

type AdminUploadResponse = {
  students: StudentReviewRow[];
  meta: AdminPaginationMeta;
};

async function fetchFiles(
  search: string,
  page: number,
  pageSize: number,
  sortBy: SortBy,
  sortDir: SortDir,
  statusFilter: StatusFilter,
): Promise<AdminUploadResponse> {
  return unwrap(
    await getAdminUploadsAction({
      q: search.trim(),
      page,
      pageSize,
      sortBy,
      sortDir,
      statusFilter,
    }),
  );
}

function toSortBy(value: string): SortBy {
  if (value === "name" || value === "email" || value === "deadline") {
    return value;
  }
  return "deadline";
}

function toSortDir(value: string): SortDir {
  return value === "desc" ? "desc" : "asc";
}

function toStatusFilter(value: string): StatusFilter {
  if (value === "pending" || value === "reviewed" || value === "all") {
    return value;
  }
  return "all";
}

export function AdminCard({
  title = "Certificados enviados",
  uploadType,
  className,
  onApprove,
  onReject,
}: AdminCardProps) {
  const [pageSize, setPageSize] = React.useState(10);
  const queryClient = useQueryClient();
  const [selectedStudent, setSelectedStudent] =
    React.useState<StudentReviewRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = React.useState(false);
  const tableViewportRef = React.useRef<HTMLDivElement>(
    null,
  ) as React.RefObject<HTMLDivElement>;
  const [searchValue, setSearchValue] = useQueryState(
    "admin_q",
    parseAsString.withDefault(""),
  );
  const [currentPage, setCurrentPage] = useQueryState(
    "admin_page",
    parseAsInteger.withDefault(1),
  );
  const [sortByRaw, setSortBy] = useQueryState(
    "admin_sortBy",
    parseAsString.withDefault("deadline"),
  );
  const [sortDirRaw, setSortDir] = useQueryState(
    "admin_sortDir",
    parseAsString.withDefault("asc"),
  );
  const [statusFilterRaw, setStatusFilter] = useQueryState(
    "admin_status",
    parseAsString.withDefault("all"),
  );
  const [draftSearchValue, setDraftSearchValue] = React.useState(searchValue);
  const hasShownLoadErrorRef = React.useRef(false);

  const sortBy = toSortBy(sortByRaw);
  const sortDir = toSortDir(sortDirRaw);
  const statusFilter = toStatusFilter(statusFilterRaw);

  React.useEffect(() => {
    setDraftSearchValue(searchValue);
  }, [searchValue]);

  const queryKey = React.useMemo(
    () => [
      "admin-uploads",
      searchValue.trim(),
      currentPage,
      pageSize,
      sortBy,
      sortDir,
      statusFilter,
    ],
    [
      searchValue,
      currentPage,
      pageSize,
      sortBy,
      sortDir,
      statusFilter,
    ],
  );

  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () =>
      fetchFiles(
        searchValue,
        currentPage,
        pageSize,
        sortBy,
        sortDir,
        statusFilter,
      ),
    placeholderData: keepPreviousData,
  });

  const showLoadingSkeleton = isLoading && !data;

  const students = React.useMemo(
    () => (data?.students ?? []) as StudentReviewRow[],
    [data?.students],
  );

  useAutoPageSize({
    tableViewportRef,
    setPageSize,
    dependencies: [
      students.length,
      isLoading,
      searchValue,
      currentPage,
      sortBy,
      sortDir,
      statusFilter,
    ],
  });

  const meta = data?.meta;
  const totalPages = Math.max(1, meta?.totalPages ?? 1);

  const handleSort = (key: SortBy) => {
    const nextSortDir =
      sortBy === key ? (sortDir === "asc" ? "desc" : "asc") : "asc";

    setSortBy(key, { history: "replace" });
    setSortDir(nextSortDir, { history: "replace" });
    setCurrentPage(1, { history: "replace" });
  };

  const SortHeader = ({
    label,
    field,
    alignRight,
  }: {
    label: string;
    field: SortBy;
    alignRight?: boolean;
  }) => {
    const active = sortBy === field;

    return (
      <button
        type="button"
        className={cn(
          "inline-flex items-center gap-1 tracking-wide text-muted-foreground transition-colors hover:text-foreground",
          alignRight && "ml-auto",
        )}
        onClick={() => handleSort(field)}
      >
        <span>{label}</span>
        {active &&
          (sortDir === "asc" ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          ))}
      </button>
    );
  };

  React.useEffect(() => {
    if (!isError) {
      hasShownLoadErrorRef.current = false;
      return;
    }

    if (hasShownLoadErrorRef.current) return;
    notify.error(
      "Não foi possível carregar os certificados",
      "Tente novamente em instantes.",
    );
    hasShownLoadErrorRef.current = true;
  }, [isError]);

  const handleApprove = async (id: string) => {
    if (!onApprove) return;
    await onApprove(id);
    await queryClient.invalidateQueries({ queryKey });
  };

  const handleReject = async (id: string) => {
    if (!onReject) return;
    await onReject(id);
    await queryClient.invalidateQueries({ queryKey });
  };

  const handleReview = async (payload: {
    id: string;
    decision: "allow" | "deny";
    hours: number;
    commentary?: string;
    complementarHourType?: ComplementarHourType;
  }) => {
    unwrap(
      await reviewCertificateAction(payload.id, {
        decision: payload.decision,
        hours: payload.hours,
        commentary: payload.commentary,
        complementarHourType: payload.complementarHourType,
      }),
    );

    await queryClient.invalidateQueries({ queryKey });
    await queryClient.invalidateQueries({
      queryKey: ["admin-notification-counts"],
    });
  };

  const openStudentDialog = (student: StudentReviewRow) => {
    setSelectedStudent(student);
    setIsDialogOpen(true);
  };

  const onboardingContent = adminComplementarOnboarding(useHourLimits());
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
            ? `${meta.totalItems} aluno${meta.totalItems === 1 ? "" : "s"} ${STATUS_FILTER_DESCRIPTION[statusFilter]}`
            : "Avalie os certificados enviados pelos alunos."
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
        end={
          <SegmentedControl
            aria-label="Filtrar por status"
            value={statusFilter}
            onValueChange={(value) => {
              setStatusFilter(value, { history: "replace" });
              setCurrentPage(1, { history: "replace" });
            }}
            options={STATUS_FILTER_OPTIONS}
          />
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
                <TableHead className="sm:w-[45%]">
                  <SortHeader label="Aluno" field="name" />
                </TableHead>
                <TableHead className="hidden sm:table-cell w-[40%] text-left">
                  <SortHeader label="E-mail" field="email" />
                </TableHead>
                <TableHead className="w-16 text-center sm:w-[16%]">
                  <span className="inline-flex w-full items-center justify-center tracking-wide text-muted-foreground">
                    Status
                  </span>
                </TableHead>
                <TableHead className="w-20 text-right sm:w-[14%]">
                  <SortHeader label="Prazo" field="deadline" alignRight />
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="stagger-children">
              {showLoadingSkeleton ? (
                <TableLoadingSkeleton rows={6} columns={4} hiddenOnMobile={[1]} />
              ) : !isError && students.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    Nenhum aluno com certificados pendentes.
                  </TableCell>
                </TableRow>
              ) : (
                students.map((student) => {
                  const isPending = student.deadline.hasPending;
                  const pendingFileCount = student.files.filter(
                    (file) => file.status === "PENDENTE",
                  ).length;
                  const deadline = isPending
                    ? ({
                        daysRemaining: student.deadline.daysRemaining,
                        isOverdue: student.deadline.isOverdue,
                      } as const)
                    : null;

                  return (
                    <TableRow
                      key={student.id}
                      className="cursor-pointer"
                      tabIndex={0}
                      onClick={() => openStudentDialog(student)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openStudentDialog(student);
                        }
                      }}
                    >
                      <TableCell className="truncate font-medium sm:w-[45%]">
                        {student.name ?? "-"}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell w-[40%] truncate text-left">
                        {student.email}
                      </TableCell>
                      <TableCell className="w-16 text-center sm:w-[16%]">
                        <div className="flex justify-center">
                          <StatusBadge
                            pending={isPending}
                            compact={!isPending}
                            count={pendingFileCount}
                          />
                        </div>
                      </TableCell>
                      <TableCell className="w-20 text-right sm:w-[14%]">
                        <div className="flex justify-end">
                          <span className="hidden sm:inline-flex">
                            <DeadlineIndicator
                              deadline={deadline}
                              compact={false}
                            />
                          </span>
                          <span className="inline-flex sm:hidden">
                            <DeadlineIndicator deadline={deadline} compact />
                          </span>
                        </div>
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

        <AdminDialog
          open={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          student={selectedStudent}
          uploadType={uploadType}
          onApprove={handleApprove}
          onReject={handleReject}
          onReview={handleReview}
        />
      </Card.Content>
      </Card>
    </>
  );
}
