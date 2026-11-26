"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DatabaseBackup } from "lucide-react";
import { getSystemStatusAction, runBackupNowAction } from "@/app/actions/admin/settings";
import { Button } from "@/components/ds/button";
import { notify } from "@/components/ds/feedback/notification";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { ActionError, unwrap } from "@/lib/action-result";
import type { SystemStatus } from "@/lib/server/data/system-status";
import { LoadError, SettingsCard, SettingsSkeleton } from "./form-parts";

const QUERY_KEY = ["admin-system-status"];
const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: "America/Sao_Paulo",
});

function formatDate(value: string | null) {
  return value ? dateTime.format(new Date(value)) : "—";
}

function formatBytes(bytes: number | null) {
  if (bytes === null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace(".", ",")} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2).replace(".", ",")} GB`;
}

const DRIVE_LABELS: Record<NonNullable<SystemStatus["backup"]["drive"]>, string> = {
  ok: "Cópia enviada",
  desativado: "Desativada",
  erro: "Falhou",
};

function BackupCard({ backup, onRun, running }: { backup: SystemStatus["backup"]; onRun: () => void; running: boolean }) {
  const neverRan = !backup.lastSuccessAt && !backup.lastRunAt;
  return (
    <SettingsCard
      title="Backup do banco"
      description="Cópia diária do banco de dados, guardada no servidor e, se configurado, no Google Drive."
      action={
        <Button intent="tertiary" className="gap-2" onClick={onRun} disabled={running}>
          {running ? <Spinner className="size-4" /> : <DatabaseBackup className="size-4" />}
          {running ? "Enfileirando…" : "Fazer backup agora"}
        </Button>
      }
    >
      <dl className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Situação</dt>
          <dd>
            {neverRan ? (
              <Badge variant="outline">Nenhum backup ainda</Badge>
            ) : backup.stale ? (
              <Badge variant="denied">Atrasado</Badge>
            ) : (
              <Badge variant="approved">Em dia</Badge>
            )}
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Último backup concluído</dt>
          <dd className="text-sm">{formatDate(backup.lastSuccessAt)}</dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Arquivo</dt>
          <dd className="break-all font-mono text-xs">
            {backup.lastFile ?? "—"}
            {backup.lastFile ? ` (${formatBytes(backup.lastSize)})` : null}
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Criptografia</dt>
          <dd className="text-sm">
            {backup.encrypted === null ? "—" : backup.encrypted ? "Ativada" : "Desativada (defina a chave de backup)"}
          </dd>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <dt className="text-xs text-muted-foreground">Cópia no Google Drive</dt>
          <dd className="flex flex-col gap-1 text-sm">
            {backup.drive ? DRIVE_LABELS[backup.drive] : "—"}
            {backup.driveError ? <span className="text-muted-foreground">{backup.driveError}</span> : null}
          </dd>
        </div>
        {backup.lastError ? (
          <div className="flex flex-col gap-1 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Último erro ({formatDate(backup.lastErrorAt)})</dt>
            <dd className="break-words text-sm text-status-denied-text">{backup.lastError}</dd>
          </div>
        ) : null}
      </dl>
    </SettingsCard>
  );
}

export function SystemStatusPanel() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => unwrap(await getSystemStatusAction()),
    refetchInterval: 10_000,
  });
  const [running, setRunning] = React.useState(false);

  if (query.isError) return <LoadError onRetry={() => void query.refetch()} />;
  if (!query.data) return <SettingsSkeleton />;
  const status = query.data;

  const runBackup = async () => {
    setRunning(true);
    try {
      unwrap(await runBackupNowAction());
      notify.success("Backup enfileirado", "A situação abaixo atualiza quando ele terminar.");
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    } catch (error) {
      notify.error(
        "Não foi possível iniciar o backup",
        error instanceof ActionError ? error.message : "Tente novamente em instantes.",
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsCard title="Serviços" description="Processos do sistema. Atualiza a cada 10 segundos.">
        <ul className="flex flex-col divide-y">
          {status.services.map((service) => (
            <li key={service.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{service.label}</span>
                <span className="text-xs text-muted-foreground">Último sinal: {formatDate(service.lastSeenAt)}</span>
              </div>
              {service.online ? (
                <Badge variant="approved">Em execução</Badge>
              ) : (
                <Badge variant="denied">Fora do ar</Badge>
              )}
            </li>
          ))}
        </ul>
      </SettingsCard>
      <BackupCard backup={status.backup} onRun={() => void runBackup()} running={running} />
    </div>
  );
}
