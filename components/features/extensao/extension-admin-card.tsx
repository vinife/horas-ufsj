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
import { ADMIN_EXTENSAO_ONBOARDING } from "@/components/features/extensao/extension-onboarding";
import { notify } from "@/components/ds/feedback/notification";
import {
  ExtensionAdminDialog,
  type AdminExtensionStudentRow,
} from "@/components/features/extensao/extension-admin-dialog";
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
import { getAdminExtensionsAction } from "@/app/actions/admin/extensions";
import { unwrap } from "@/lib/action-result";
import { cn } from "@/lib/utils";

type ExtensionAdminCardProps = {
  title?: string;
  className?: string;
};

type ExtensionListResponse = {
  students: AdminExtensionStudentRow[];
  meta: {
    totalItems: number;
    totalPages: number;
    currentPage: number;
    pageSize: number;
  };
};

async function fetchStudents(
  search: string,
  page: number,
  pageSize: number,
): Promise<ExtensionListResponse> {
  return unwrap(
    await getAdminExtensionsAction({ q: search.trim(), page, pageSize }),
  );
}

function countPending(row: AdminExtensionStudentRow) {
  return row.projects.filter(
    (project) =>
      project.status === "PENDING" ||
      (project.status === "ACTIVE" && project.certificate?.status === "PENDING"),
  ).length;
}

export function ExtensionAdminCard({
  title = "Extensão",
  className,
}: ExtensionAdminCardProps) {
  const [pageSize, setPageSize] = React.useState(10);
  const queryClient = useQueryClient();
  const hasShownLoadErrorRef = React.useRef(false);
  const [selectedStudent, setSelectedStudent] =
    React.useState<AdminExtensionStudentRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = React.useState(false);
  const tableViewportRef = React.useRef<HTMLDivElement>(
    null,
  ) as React.RefObject<HTMLDivElement>;
  const [searchValue, setSearchValue] = useQueryState(
    "extensao_q",
    parseAsString.withDefault(""),
  );
  const [currentPage, setCurrentPage] = useQueryState(
    "extensao_page",
    parseAsInteger.withDefault(1),
  );
  const [draftSearchValue, setDraftSearchValue] = React.useState(searchValue);

  React.useEffect(() => {
    setDraftSearchValue(searchValue);
  }, [searchValue]);

  const queryKey = React.useMemo(
    () => ["admin-extensions", searchValue.trim(), currentPage, pageSize],
    [searchValue, currentPage, pageSize],
  );

  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchStudents(searchValue, currentPage, pageSize),
    placeholderData: keepPreviousData,
  });

  const showLoadingSkeleton = isLoading && !data;

  const students = React.useMemo(() => data?.students ?? [], [data?.students]);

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
      "Não foi possível carregar os projetos",
      "Tente novamente em instantes.",
    );
    hasShownLoadErrorRef.current = true;
  }, [isError]);

  const refreshAfterMutation = React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin-extensions"] });
    await queryClient.invalidateQueries({
      queryKey: ["admin-notification-counts"],
    });
  }, [queryClient]);

  const openStudentDialog = (student: AdminExtensionStudentRow) => {
    setSelectedStudent(student);
    setIsDialogOpen(true);
  };

  const onboarding = useOnboarding(ADMIN_EXTENSAO_ONBOARDING.key);

  return (
    <>
      <OnboardingDialog
        open={onboarding.open}
        onOpenChange={onboarding.setOpen}
        content={ADMIN_EXTENSAO_ONBOARDING}
      />

      <PageHeader
        title={title}
        help={<OnboardingButton onClick={() => onboarding.setOpen(true)} />}
        description={
          meta
            ? `${meta.totalItems} aluno${meta.totalItems === 1 ? "" : "s"} com projetos cadastrados`
            : "Avalie os projetos e certificados de extensão dos alunos."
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
                <TableHead className="hidden sm:table-cell w-[35%] text-left">
                  E-mail
                </TableHead>
                <TableHead className="w-[15%] text-center">Projetos</TableHead>
                <TableHead className="w-[15%] text-center">
                  Pendentes
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="stagger-children">
              {showLoadingSkeleton ? (
                <TableLoadingSkeleton rows={6} columns={4} hiddenOnMobile={[1]} />
              ) : !isError && students.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    {searchValue.trim()
                      ? "Nenhum aluno encontrado."
                      : "Nenhum projeto de extensão cadastrado."}
                  </TableCell>
                </TableRow>
              ) : (
                students.map((student) => {
                  const pending = countPending(student);

                  return (
                    <TableRow
                      key={student.userId}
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
                      <TableCell className="w-[35%] truncate font-medium">
                        {student.name ?? "-"}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell w-[35%] truncate text-left">
                        {student.email}
                      </TableCell>
                      <TableCell className="w-[15%] text-center">
                        {student.projects.length}
                      </TableCell>
                      <TableCell className="w-[15%] text-center">
                        {pending > 0 ? (
                          <div className="flex justify-center">
                            <Badge variant="pending">{pending}</Badge>
                          </div>
                        ) : (
                          "-"
                        )}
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

        <ExtensionAdminDialog
          open={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          student={selectedStudent}
          onMutated={refreshAfterMutation}
          onStudentUpdate={setSelectedStudent}
        />
      </Card.Content>
      </Card>
    </>
  );
}
