"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDownIcon, Trash2 } from "lucide-react";
import type { ComplementarHourType } from "@prisma/client";
import { Card } from "@/components/ds/card";
import { Button } from "@/components/ds/button";
import { FileViewerDialog } from "@/components/shared/file-viewer/file-viewer-dialog";
import { notify } from "@/components/ds/feedback/notification";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UploadInput } from "@/components/shared/upload-input";
import { HoursMeterSummary } from "@/components/ds/data/hours-meter";
import { TableLoadingSkeleton } from "@/components/ds/data/table-loading-skeleton";
import {
  uploadAccept,
  MAX_UPLOAD_SIZE_BYTES,
} from "@/lib/schemas/upload.schema";
import {
  deleteStudentUploadAction,
  getStudentUploadsAction,
} from "@/app/actions/student/uploads";
import { unwrap } from "@/lib/action-result";
import { cn } from "@/lib/utils";
import {
  COMPLEMENTAR_HOUR_TYPE_CAPS,
  COMPLEMENTAR_HOUR_TYPE_LABELS,
} from "@/lib/constants/complementar-hour-types";

/** Upload via Route Handler para permitir barra de progresso (XHR). */
const UPLOAD_ENDPOINT = "/api/student/uploads/complementar";
const UPLOADS_QUERY_KEY = ["student-uploads", "complementar"] as const;

type FileStatus = "PENDING" | "APPROVED" | "REJECTED";

export type UploadedFile = {
  id: string;
  title: string;
  hours: number;
  status: FileStatus;
  feedback?: string | null;
  fileUrl: string;
  createdAt: string;
  hourType?: ComplementarHourType | null;
};

type HourTypeSummary = {
  key: ComplementarHourType | "SEM_TIPO";
  label: string;
  /** Horas aprovadas que contam (já limitadas ao teto do tipo). */
  hours: number;
  cap: number | null;
};

/** Agrupa as horas aprovadas por tipo do Anexo I, aplicando o teto de cada tipo. */
function summarizeHoursByType(files: UploadedFile[]): HourTypeSummary[] {
  const totals = new Map<ComplementarHourType | "SEM_TIPO", number>();
  for (const file of files) {
    if (file.status !== "APPROVED" || file.hours <= 0) continue;
    const key = file.hourType ?? "SEM_TIPO";
    totals.set(key, (totals.get(key) ?? 0) + file.hours);
  }

  return Array.from(totals, ([key, hours]) => {
    if (key === "SEM_TIPO") {
      return { key, label: "Sem tipo definido", hours, cap: null };
    }
    const cap = COMPLEMENTAR_HOUR_TYPE_CAPS[key];
    return {
      key,
      label: COMPLEMENTAR_HOUR_TYPE_LABELS[key],
      hours: cap === null ? hours : Math.min(hours, cap),
      cap,
    };
  }).sort((a, b) => b.hours - a.hours);
}

type UploadCardProps = {
  title?: string;
  subtitle?: string;
  limit?: number;
  className?: string;
  files?: UploadedFile[];
  onUpload?: (files: File[]) => void | Promise<void>;
  onDelete?: (id: string) => void | Promise<void>;
};

type UploadProgressContext = {
  setProgress: (progress: number) => void;
};

type UploadFilesResponse = {
  files: UploadedFile[];
  limit?: number;
};

async function fetchFiles(): Promise<UploadFilesResponse> {
  const data = unwrap(await getStudentUploadsAction());
  return {
    files: data.files.map((file) => ({ ...file, hours: file.hours ?? 0 })),
    limit: data.limit,
  };
}

async function deleteFile(id: string) {
  unwrap(await deleteStudentUploadAction(id));
}

function formatStatus(status: FileStatus) {
  switch (status) {
    case "APPROVED":
      return { label: "Aprovado", variant: "approved" as const };
    case "REJECTED":
      return { label: "Rejeitado", variant: "denied" as const };
    default:
      return { label: "Pendente", variant: "pending" as const };
  }
}

export function UploadCard({
  title = "Horas",
  subtitle = "Envie seus arquivos em .pdf, .jpeg ou .png para que possam ser avaliados pela coordenação.",
  limit,
  className,
  files: providedFiles,
  onUpload,
  onDelete,
}: UploadCardProps) {
  const queryClient = useQueryClient();
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [viewingFile, setViewingFile] = React.useState<UploadedFile | null>(
    null,
  );
  const hasShownLoadErrorRef = React.useRef(false);
  const queryKey = UPLOADS_QUERY_KEY;
  const { data: fetchedData, isError, isLoading } = useQuery({
    queryKey,
    queryFn: fetchFiles,
    enabled: !providedFiles,
  });

  const resolvedData = React.useMemo(() => {
    const resolvedLimit = Number.isFinite(limit ?? NaN)
      ? Number(limit)
      : Number.isFinite(fetchedData?.limit ?? NaN)
        ? Number(fetchedData?.limit)
        : null;

    return {
      files: providedFiles ?? fetchedData?.files ?? [],
      limit: resolvedLimit,
    };
  }, [fetchedData?.files, fetchedData?.limit, limit, providedFiles]);

  const files = resolvedData.files;
  // Primeira carga: sem dados ainda (refetches mantêm os dados na tela).
  const showLoadingSkeleton = !providedFiles && isLoading && !fetchedData;
  const limitValue = resolvedData.limit;

  const hoursByType = React.useMemo(() => summarizeHoursByType(files), [files]);
  // Soma já com os tetos por tipo (ex.: estágio até 180h), como nos marcos de horas.
  const approvedHours = React.useMemo(
    () => hoursByType.reduce((total, item) => total + item.hours, 0),
    [hoursByType],
  );

  React.useEffect(() => {
    if (!isError) {
      hasShownLoadErrorRef.current = false;
      return;
    }

    if (hasShownLoadErrorRef.current) return;
    notify.error(
      "Falha ao carregar arquivos",
      "Não foi possível carregar os arquivos enviados.",
    );
    hasShownLoadErrorRef.current = true;
  }, [isError]);

  const uploadSingleFile = React.useCallback(
    async (file: File, context: UploadProgressContext) => {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("title", file.name.replace(/\.[^.]+$/, ""));
      formData.append("hours", "1");

      const result = await new Promise<
        { ok: true } | { ok: false; error: string }
      >((resolve) => {
        const xhr = new XMLHttpRequest();

        xhr.open("POST", UPLOAD_ENDPOINT);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            context.setProgress((event.loaded / event.total) * 100);
          }
        };
        xhr.onerror = () => {
          const error =
            xhr.status === 0
              ? "Nao foi possivel ler o arquivo para envio. Tente selecionar o arquivo pelo botao ou mova-o para uma pasta local antes de enviar."
              : "Falha de conexão ao enviar arquivo.";
          resolve({ ok: false, error });
        };
        xhr.onabort = () => {
          resolve({ ok: false, error: "Envio cancelado antes da conclusao." });
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            context.setProgress(100);
            resolve({ ok: true });
            return;
          }

          try {
            const data = JSON.parse(xhr.responseText) as { error?: string };
            resolve({
              ok: false,
              error: data.error ?? "Falha ao enviar arquivo.",
            });
          } catch {
            resolve({ ok: false, error: "Falha ao enviar arquivo." });
          }
        };

        try {
          xhr.send(formData);
        } catch {
          resolve({
            ok: false,
            error:
              "Nao foi possivel ler o arquivo para envio. Tente selecionar o arquivo pelo botao ou mova-o para uma pasta local antes de enviar.",
          });
        }
      });

      if (!result.ok) {
        return { status: "error" as const, error: result.error };
      }

      await queryClient.invalidateQueries({ queryKey });
      return { status: "success" as const };
    },
    [queryClient, queryKey],
  );

  const handleDelete = async (id: string) => {
    try {
      setDeletingId(id);
      if (onDelete) {
        await onDelete(id);
      } else {
        await deleteFile(id);
      }
      await queryClient.invalidateQueries({ queryKey });
      notify.success("Arquivo excluído", "O arquivo foi removido com sucesso.");
    } catch (error) {
      notify.error(
        "Falha ao excluir arquivo",
        error instanceof Error
          ? error.message
          : "Não foi possível excluir o arquivo.",
      );
    } finally {
      setDeletingId((currentId) => (currentId === id ? null : currentId));
    }
  };

  return (
    <Card className={cn("mx-auto w-full max-w-3xl", className)}>
      <Card.Header className="space-y-2 text-center">
        <Card.Title className="text-2xl font-bold tracking-tight sm:text-3xl">
          {title}
        </Card.Title>
        <Card.Description className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
          {subtitle}
        </Card.Description>
      </Card.Header>

      <Card.Content className="space-y-6">
        <Collapsible
          disabled={showLoadingSkeleton}
          className="rounded-lg border bg-muted/30 shadow-sm"
        >
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="group w-full rounded-lg p-4 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent"
              aria-label="Horas aprovadas: ver horas por tipo"
            >
              <HoursMeterSummary
                approved={approvedHours}
                limit={limitValue ?? 0}
                loading={showLoadingSkeleton}
                trailing={
                  <ChevronDownIcon
                    aria-hidden
                    className="size-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
                  />
                }
              />
            </button>
          </CollapsibleTrigger>

          <CollapsibleContent className="data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0">
            <div className="border-t px-4 pt-3 pb-4">
              {hoursByType.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma hora aprovada ainda.
                </p>
              ) : (
                <ul className="space-y-3">
                  {hoursByType.map((item) => {
                    // Sem teto: a barra mostra a participação no limite total.
                    const reference = item.cap ?? limitValue ?? 0;
                    const value =
                      reference > 0
                        ? Math.min((item.hours / reference) * 100, 100)
                        : 0;
                    const reachedCap =
                      item.cap !== null && item.hours >= item.cap;
                    return (
                      <li key={item.key} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span
                            className="min-w-0 truncate text-foreground"
                            title={item.label}
                          >
                            {item.label}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            {reachedCap && (
                              <Badge variant="approved">Teto atingido</Badge>
                            )}
                            <span className="tabular-nums text-muted-foreground">
                              {item.cap === null ? (
                                <>
                                  <span className="font-medium text-foreground">
                                    {item.hours}h
                                  </span>{" "}
                                  · sem teto
                                </>
                              ) : (
                                <>
                                  <span className="font-medium text-foreground">
                                    {item.hours}
                                  </span>
                                  /{item.cap}h
                                </>
                              )}
                            </span>
                          </span>
                        </div>
                        <Progress
                          value={value}
                          className="h-1.5"
                          aria-label={`${item.label}: ${item.hours} horas`}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>

        <UploadInput
          multiple
          accept={uploadAccept}
          maxSize={MAX_UPLOAD_SIZE_BYTES}
          uploadFile={uploadSingleFile}
          onChange={(files) => onUpload?.(files)}
        />

        {(showLoadingSkeleton || files.length > 0) && (
          <div className="space-y-3">
            {/* table-fixed: o nome do arquivo ocupa o espaço restante (com
                reticências) e Status/Ações nunca saem da tela no mobile. */}
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead>Arquivo</TableHead>
                  <TableHead className="w-28">Status</TableHead>
                  <TableHead className="w-16 text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {showLoadingSkeleton && (
                  <TableLoadingSkeleton rows={3} columns={3} />
                )}
                {files.map((file) => {
                  const status = formatStatus(file.status);
                  const isDeleteDisabled =
                    file.status === "APPROVED" || deletingId === file.id;
                  const badgeTitle =
                    file.status === "REJECTED" && file.feedback?.trim()
                      ? file.feedback.trim()
                      : file.status === "APPROVED"
                        ? `${file.hours}h aprovada${file.hours === 1 ? "" : "s"}`
                        : undefined;
                  return (
                    <TableRow key={file.id}>
                      <TableCell>
                        <button
                          type="button"
                          onClick={() => setViewingFile(file)}
                          title={file.title}
                          className="block w-full truncate text-left text-primary hover:underline"
                        >
                          {file.title}
                        </button>
                      </TableCell>
                      <TableCell>
                        <Badge variant={status.variant} title={badgeTitle}>
                          {status.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          intent="tertiary"
                          size="icon-sm"
                          onClick={() => handleDelete(file.id)}
                          disabled={isDeleteDisabled}
                          aria-label={`Excluir ${file.title}`}
                          title="Excluir"
                        >
                          {deletingId === file.id ? <Spinner /> : <Trash2 />}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card.Content>

      <FileViewerDialog
        open={viewingFile !== null}
        onOpenChange={(open) => {
          if (!open) setViewingFile(null);
        }}
        fileUrl={viewingFile ? `/api/files/certificate/${viewingFile.id}` : ""}
        fileName={viewingFile?.title}
      />
    </Card>
  );
}
