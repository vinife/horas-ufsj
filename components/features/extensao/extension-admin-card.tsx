"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ds/card";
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
import { TableLoadingSkeleton } from "@/components/ds/data/table-loading-skeleton";
import { Badge } from "@/components/ui/badge";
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

async function fetchStudents(): Promise<AdminExtensionStudentRow[]> {
  return unwrap(await getAdminExtensionsAction()).students;
}

const ADMIN_EXTENSIONS_QUERY_KEY = ["admin-extensions"] as const;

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
  const queryClient = useQueryClient();
  const queryKey = ADMIN_EXTENSIONS_QUERY_KEY;
  const hasShownLoadErrorRef = React.useRef(false);
  const [selectedStudent, setSelectedStudent] =
    React.useState<AdminExtensionStudentRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = React.useState(false);

  const { data: students, isLoading, isError } = useQuery({
    queryKey,
    queryFn: fetchStudents,
  });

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
    await queryClient.invalidateQueries({ queryKey });
    await queryClient.invalidateQueries({
      queryKey: ["admin-notification-counts"],
    });
  }, [queryClient, queryKey]);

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
          students
            ? `${students.length} aluno${students.length === 1 ? "" : "s"} com projetos cadastrados`
            : "Avalie os projetos e certificados de extensão dos alunos."
        }
      />

      <Card className={cn("min-h-0 flex-1", className)}>
      <Card.Content className="flex min-h-0 flex-1 flex-col gap-4">
        {isError && (
          <div className="text-sm text-muted-foreground">
            Tente novamente em instantes.
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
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
              {isLoading ? (
                <TableLoadingSkeleton rows={6} columns={4} hiddenOnMobile={[1]} />
              ) : !isError && (!students || students.length === 0) ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    Nenhum projeto de extensão cadastrado.
                  </TableCell>
                </TableRow>
              ) : (
                (students ?? []).map((student) => {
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
