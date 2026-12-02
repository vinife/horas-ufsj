"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { unwrap } from "@/lib/action-result";
import type { EmailRuleSetKey } from "@/lib/email/inbox/rules";
import { getMailImportJobAction, getMailImportPanelAction, reprocessReviewedEmailAction, requestMailImportAction, saveMailReviewBodyAction } from "@/app/actions/admin/mail-import";
import { toast } from "sonner";
import { EmailRuleSettings } from "./email-rule-settings";

type Modality = Exclude<EmailRuleSetKey, "AI_EVALUATION">;

const LABELS: Record<Modality, string> = {
  COMPLEMENTAR: "Complementar",
  EXTENSAO: "Extensão",
  ESTAGIO: "Estágio",
};

function pause(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function EmailImportPanel({ modality }: { modality: Modality }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [importing, setImporting] = React.useState(false);
  const queryKey = ["mail-import-panel", modality] as const;
  const query = useQuery({
    queryKey,
    queryFn: async () => unwrap(await getMailImportPanelAction(modality)),
  });

  async function importNow() {
    setImporting(true);
    try {
      const { jobId } = unwrap(await requestMailImportAction(modality));
      const result = await waitForJob(jobId);
      if (!result) {
        toast.info("A leitura continua em andamento", { description: "Os pedidos aparecerão nesta aba quando o worker concluir." });
      } else {
        toast.success("Importação concluída", {
          description: `${result.enqueued ?? 0} pedido(s) criado(s); ${result.review ?? 0} para revisão.`,
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ["admin-complementar"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-extensions"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-internships"] }),
      ]);
      router.refresh();
    } catch (error) {
      toast.error("Não foi possível importar os e-mails", {
        description: error instanceof Error ? error.message : "Tente novamente em instantes.",
      });
    } finally {
      setImporting(false);
    }
  }

  async function waitForJob(jobId: string | undefined) {
    if (!jobId) throw new Error("A leitura não retornou um identificador de acompanhamento.");
    for (let attempt = 0; attempt < 180; attempt += 1) {
      await pause(1000);
      const status = unwrap(await getMailImportJobAction({ modality, jobId }));
      if (status.state === "completed") return status.result as { enqueued?: number; rejected?: number; review?: number } | null;
      if (status.state === "failed" || status.state === "missing") {
        throw new Error(status.error ?? "A leitura da caixa não foi concluída.");
      }
    }
    return null;
  }

  async function retryReview(inboundEmailId: string) {
    setImporting(true);
    try {
      const { jobId } = unwrap(await reprocessReviewedEmailAction({ modality, inboundEmailId }));
      const result = await waitForJob(jobId);
      if (result) toast.success("E-mail reprocessado", { description: `${result.enqueued ?? 0} pedido(s) criado(s); ${result.review ?? 0} continuam para revisão.` });
      await queryClient.invalidateQueries({ queryKey });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-complementar"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-extensions"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-internships"] }),
      ]);
      router.refresh();
    } catch (error) {
      toast.error("Não foi possível reprocessar o e-mail", { description: error instanceof Error ? error.message : "Tente novamente em instantes." });
    } finally {
      setImporting(false);
    }
  }

  if (query.isPending) return null;
  if (query.isError) return <p className="text-sm text-destructive">Não foi possível carregar a configuração de importação.</p>;

  const { canImport, mailboxConfigured, importerEmail, signedInEmail } = query.data;
  const normalizedImporterEmail = importerEmail?.toLowerCase() ?? "";
  const sameAccount = Boolean(signedInEmail && normalizedImporterEmail && signedInEmail === normalizedImporterEmail);

  return (
    <div className="space-y-3">
      <Card>
        <Card.Content className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="text-sm">
            <p className="font-medium">Importação de e-mails de {LABELS[modality]}</p>
            <p className="text-muted-foreground">
              {sameAccount
                ? `Conta autorizada: ${importerEmail}`
                : `Entre no Horas UFSJ com ${importerEmail || "a conta configurada"} para importar nesta aba.`}
            </p>
            {!mailboxConfigured ? <p className="mt-1 text-destructive">Configure e habilite esta caixa em Configurações → Caixas de entrada.</p> : null}
          </div>
          <Button disabled={!canImport || !mailboxConfigured || importing} onClick={() => void importNow()}>
            {importing ? "Importando…" : "Importar e-mails"}
          </Button>
        </Card.Content>
      </Card>
      <details className="group">
        <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">Regras de classificação e criação</summary>
        <div className="mt-3"><EmailRuleSettings ruleSetKey={modality} /></div>
      </details>
      {query.data.reviewRows.length > 0 ? (
        <Card>
          <Card.Header>
            <Card.Title>E-mails para revisão ({query.data.reviewRows.length})</Card.Title>
            <p className="text-sm text-muted-foreground">Ajuste as regras e reenvie cada e-mail para processamento.</p>
          </Card.Header>
          <Card.Content className="space-y-3">
            {query.data.reviewRows.map((row) => (
              <ReviewMailCard key={row.id} row={row} canImport={canImport} importing={importing} onSave={async (body) => {
                unwrap(await saveMailReviewBodyAction({ modality, inboundEmailId: row.id, body }));
                await queryClient.invalidateQueries({ queryKey });
                toast.success("Texto de revisão salvo");
              }} onRetry={() => retryReview(row.id)} />
            ))}
          </Card.Content>
        </Card>
      ) : null}
    </div>
  );
}

function ReviewMailCard({
  row,
  canImport,
  importing,
  onSave,
  onRetry,
}: {
  row: {
    id: string;
    fromAddress: string;
    subject: string | null;
    textBody: string | null;
    reviewBodyOverride: string | null;
    reason: string | null;
    attachmentInfo: unknown;
  };
  canImport: boolean;
  importing: boolean;
  onSave: (body: string) => Promise<void>;
  onRetry: () => Promise<void>;
}) {
  const [body, setBody] = React.useState(row.reviewBodyOverride ?? row.textBody ?? "");
  const [saving, setSaving] = React.useState(false);
  const attachments = Array.isArray(row.attachmentInfo) ? row.attachmentInfo as { fileName: string; mimeType: string }[] : [];
  const dirty = body !== (row.reviewBodyOverride ?? row.textBody ?? "");
  async function save() {
    setSaving(true);
    try { await onSave(body); } catch {
      toast.error("Não foi possível salvar o texto", { description: "Tente novamente em instantes." });
    } finally { setSaving(false); }
  }
  return (
    <article className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{row.subject || "E-mail sem assunto"}</p>
          <p className="text-xs text-muted-foreground">{row.fromAddress} · {row.reason}</p>
        </div>
        <Button size="sm" intent="secondary" disabled={!canImport || importing || dirty} onClick={() => void onRetry()}>
          Reprocessar
        </Button>
      </div>
      {attachments.length ? <p className="text-xs text-muted-foreground">Anexos: {attachments.map((file) => `${file.fileName} (${file.mimeType})`).join(", ")}</p> : null}
      <label className="block text-xs font-medium">Corpo usado para aplicar as regras
        <textarea className="mt-1 min-h-32 w-full rounded-md border bg-background p-2 text-sm font-normal" maxLength={10_000} value={body} onChange={(event) => setBody(event.target.value)} disabled={!canImport || importing} />
      </label>
      {dirty ? <Button size="sm" intent="tertiary" disabled={!canImport || saving || importing} onClick={() => void save()}>{saving ? "Salvando…" : "Salvar texto corrigido"}</Button> : null}
    </article>
  );
}
