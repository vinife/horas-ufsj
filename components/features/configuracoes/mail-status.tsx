"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { getMailStatusAction, retryFailedMailJobsAction } from "@/app/actions/admin/settings";
import { Button } from "@/components/ds/button";
import { notify } from "@/components/ds/feedback/notification";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { ActionError, unwrap } from "@/lib/action-result";
import type { StatusQueue } from "@/lib/schemas/settings.schema";
import { LoadError, SettingsCard, SettingsSkeleton } from "./form-parts";

const QUEUE_LABELS: Record<StatusQueue, string> = {
  "send-mail": "Envio de e-mails",
  "mail-inbox": "Leitura das caixas",
  "scheduled-emails": "Resumos e lembretes",
  "settings-test-mail": "Testes de conexão",
  certificados: "Pré-análise dos certificados (IA)",
  "db-backup": "Backup e purga da auditoria",
};

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium" });

function formatDate(value: string | null) {
  return value ? dateTime.format(new Date(value)) : "—";
}

function plural(count: number, singular: string, pluralForm: string) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function MailStatusPanel() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin-mail-status"],
    queryFn: async () => unwrap(await getMailStatusAction()),
    refetchInterval: 10_000,
  });
  const [retrying, setRetrying] = React.useState<StatusQueue | null>(null);

  if (query.isError) return <LoadError onRetry={() => void query.refetch()} />;
  if (!query.data) return <SettingsSkeleton />;
  const status = query.data;

  const retry = async (queue: StatusQueue) => {
    setRetrying(queue);
    try {
      const { retried } = unwrap(await retryFailedMailJobsAction({ queue }));
      notify.success(retried === 0 ? "Nenhuma falha para reprocessar" : `${plural(retried, "item reenviado", "itens reenviados")} para a fila`);
      await queryClient.invalidateQueries({ queryKey: ["admin-mail-status"] });
    } catch (error) {
      notify.error(
        "Não foi possível reprocessar as falhas",
        error instanceof ActionError ? error.message : "Tente novamente em instantes.",
      );
    } finally {
      setRetrying(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsCard
        title="Mail-worker"
        description="Processo que envia e lê os e-mails. Atualiza a cada 10 segundos."
        action={
          <Button intent="tertiary" className="gap-2" onClick={() => void query.refetch()} disabled={query.isFetching}>
            <RefreshCw className={query.isFetching ? "size-4 animate-spin" : "size-4"} />
            Atualizar
          </Button>
        }
      >
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <dt className="text-xs text-muted-foreground">Situação</dt>
            <dd>
              {status.worker.online ? (
                <Badge variant="approved">Em execução</Badge>
              ) : (
                <Badge variant="denied">Fora do ar</Badge>
              )}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-xs text-muted-foreground">Último sinal</dt>
            <dd className="text-sm">{formatDate(status.worker.lastSeenAt)}</dd>
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Envio</dt>
            <dd className="flex flex-col gap-1 text-sm">
              {status.send.active ? (
                <Badge variant="approved">Ativo</Badge>
              ) : (
                <>
                  <Badge variant="pending">Desativado</Badge>
                  <span className="text-muted-foreground">{status.send.issues.join(" ")}</span>
                </>
              )}
            </dd>
          </div>
        </dl>
      </SettingsCard>

      <SettingsCard title="Caixas de entrada">
        <ul className="flex flex-col divide-y">
          {status.inboxes.map((inbox) => (
            <li key={inbox.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">{inbox.label}</span>
                {inbox.active ? (
                  <Badge variant="approved">Lendo</Badge>
                ) : (
                  <Badge variant="outline">Inativa</Badge>
                )}
              </div>
              {!inbox.active && inbox.issues.length > 0 ? (
                <p className="text-sm text-muted-foreground">{inbox.issues.join(" ")}</p>
              ) : null}
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                <dt className="text-muted-foreground">Última leitura</dt>
                <dd>{formatDate(inbox.lastRunAt)}</dd>
                <dt className="text-muted-foreground">Última leitura sem erro</dt>
                <dd>{formatDate(inbox.lastSuccessAt)}</dd>
                {inbox.lastError ? (
                  <>
                    <dt className="text-muted-foreground">Último erro ({formatDate(inbox.lastErrorAt)})</dt>
                    <dd className="break-words text-status-denied-text">{inbox.lastError}</dd>
                  </>
                ) : null}
              </dl>
            </li>
          ))}
        </ul>
      </SettingsCard>

      <SettingsCard title="Filas" description="Itens aguardando, em andamento e com falha definitiva.">
        <ul className="flex flex-col divide-y">
          {status.queues.map((queue) => (
            <li key={queue.name} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{QUEUE_LABELS[queue.name]}</span>
                <span className="text-xs text-muted-foreground">
                  {plural(queue.waiting + queue.paused + queue.delayed, "aguardando", "aguardando")} ·{" "}
                  {plural(queue.active, "em andamento", "em andamento")} ·{" "}
                  {plural(queue.failed, "com falha", "com falha")}
                </span>
              </div>
              <Button
                intent="tertiary"
                className="gap-2"
                disabled={queue.failed === 0 || retrying !== null}
                onClick={() => void retry(queue.name)}
              >
                {retrying === queue.name ? <Spinner className="size-4" /> : <RefreshCw className="size-4" />}
                {retrying === queue.name ? "Reprocessando…" : "Reprocessar falhas"}
              </Button>
            </li>
          ))}
        </ul>
      </SettingsCard>
    </div>
  );
}
