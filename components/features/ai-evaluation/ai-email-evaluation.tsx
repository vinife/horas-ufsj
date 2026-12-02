"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { disconnectAiEvaluationGmailAction, importAiEvaluationEmailsAction, saveAiEvaluationReviewAction } from "@/app/actions/admin/ai-evaluation";
import { unwrap } from "@/lib/action-result";
import { toast } from "sonner";
import { EmailRuleSettings } from "@/components/features/email-rules/email-rule-settings";

type EvaluationMessage = {
  id: string;
  gmailMessageId: string;
  studentEmail: string;
  studentName: string | null;
  subject: string;
  fileName: string | null;
  mimeType: string | null;
  receivedAt: string | null;
  replyText: string;
  studentMessageBody: string | null;
  aiStatus: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED" | "NEEDS_REVIEW";
  aiDecision: "APPROVED" | "REJECTED" | "PENDING" | null;
  aiSuggestedTitle: string | null;
  aiSuggestedHours: number | null;
  aiSuggestedHourType: string | null;
  aiFeedback: string | null;
  humanDecision: "APPROVED" | "REJECTED" | null;
  match: "MATCH" | "MISMATCH" | "UNREVIEWED";
};
type Review = { match: "MATCH" | "MISMATCH" | "UNREVIEWED" };

export function AiEmailEvaluation({
  enabled,
  data,
}: {
  enabled: boolean;
  data: { connectedEmail: string | null; messages: EvaluationMessage[]; reviews: Review[] };
}) {
  const router = useRouter();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);
  const matches = data.reviews.filter((review) => review.match === "MATCH").length;
  const mismatches = data.reviews.filter((review) => review.match === "MISMATCH").length;

  React.useEffect(() => {
    const search = new URLSearchParams(window.location.search);
    const email = search.get("connected");
    if (email) toast.success(`Caixa conectada: ${email}`);
    if (search.get("error")) toast.error("Não foi possível conectar a caixa do Gmail.");
  }, []);

  React.useEffect(() => {
    if (!data.messages.some((message) => message.aiStatus === "QUEUED" || message.aiStatus === "PROCESSING")) return;
    const timer = window.setInterval(() => router.refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [data.messages, router]);

  async function save(message: EvaluationMessage, decision: "APPROVED" | "REJECTED") {
    setBusyId(message.id);
    try {
      unwrap(await saveAiEvaluationReviewAction({
        gmailMessageId: message.gmailMessageId,
        humanDecision: decision,
      }));
      toast.success("Comparação registrada");
      router.refresh();
    } catch {
      toast.error("Não foi possível salvar a comparação", { description: "Tente novamente em instantes." });
    } finally {
      setBusyId(null);
    }
  }

  async function disconnect() {
    try {
      unwrap(await disconnectAiEvaluationGmailAction());
      toast.success("Caixa desconectada");
      router.refresh();
    } catch {
      toast.error("Não foi possível desconectar a caixa", { description: "Tente novamente em instantes." });
    }
  }

  async function importEmails() {
    setImporting(true);
    try {
      const result = unwrap(await importAiEvaluationEmailsAction());
      toast.success(`${result.imported} ${result.imported === 1 ? "pedido enviado" : "pedidos enviados"} para análise`, {
        description: result.needsReview ? `${result.needsReview} e-mail(s) aguardam revisão das regras.` : undefined,
      });
      router.refresh();
    } catch {
      toast.error("Não foi possível importar os pedidos", { description: "Tente novamente em instantes." });
    } finally {
      setImporting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-5 p-4 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Avaliação da IA por e-mail</h1>
          <p className="mt-1 text-sm text-muted-foreground">Compare os pareceres enviados pelo admin com as análises do sistema.</p>
        </div>
        <Button asChild intent="tertiary"><Link href="/admin">Voltar ao painel</Link></Button>
      </div>

      {!enabled ? (
        <Card><Card.Content className="py-6 text-sm">Ferramenta desativada. Para habilitar durante o desenvolvimento, defina <code>AI_EMAIL_EVALUATION_ENABLED=true</code> e use um ambiente diferente de produção.</Card.Content></Card>
      ) : (
        <>
          <Card>
            <Card.Content className="flex flex-wrap items-center justify-between gap-4 py-5">
              <div>
                <p className="font-medium">{data.connectedEmail ? `Conectado: ${data.connectedEmail}` : "Conecte a caixa usada nas análises"}</p>
                <p className="mt-1 text-sm text-muted-foreground">A caixa pode ser um Gmail pessoal. O acesso é somente de leitura e fica vinculado a esta conta administrativa do sistema.</p>
              </div>
              {!data.connectedEmail ? <Button asChild><a href="/api/admin/ai-evaluation/connect">Entrar com o Gmail</a></Button> : null}
              {data.connectedEmail ? <Button intent="tertiary" onClick={() => void disconnect()}>Desconectar</Button> : null}
              {data.connectedEmail ? <Button intent="secondary" disabled={importing} onClick={() => void importEmails()}>{importing ? "Importando…" : "Importar pedidos do Gmail"}</Button> : null}
            </Card.Content>
          </Card>

          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Comparações iguais" value={matches} />
            <Stat label="Comparações diferentes" value={mismatches} />
            <Stat label="Amostras no sistema" value={data.messages.length} />
          </div>
          <p className="text-xs text-muted-foreground">A importação cria amostras próprias e as envia à mesma fila de análise por IA. Até 50 anexos por importação.</p>
          <details className="group">
            <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">Regras para identificar pedidos e respostas</summary>
            <div className="mt-3"><EmailRuleSettings ruleSetKey="AI_EVALUATION" /></div>
          </details>

          {data.messages.length === 0 ? (
            <Card><Card.Content className="py-8 text-center text-sm text-muted-foreground">Nenhuma amostra importada ainda. Conecte o Gmail e importe os pedidos com anexos enviados por alunos.</Card.Content></Card>
          ) : data.messages.map((message) => {
            const aiReady = message.aiStatus === "COMPLETED" && message.aiDecision !== null;
            return (
              <Card key={message.id}>
                <Card.Header>
                  <Card.Title className="text-base">{message.subject}</Card.Title>
                  <p className="text-sm text-muted-foreground">{message.studentName ? `${message.studentName} · ` : ""}{message.studentEmail}{message.receivedAt ? ` · ${new Date(message.receivedAt).toLocaleString("pt-BR")}` : ""}</p>
                </Card.Header>
                <Card.Content className="space-y-4">
                  {message.match === "MATCH" ? <p className="text-sm font-medium text-green-700">Pareceres iguais</p> : null}
                  {message.match === "MISMATCH" ? <p className="text-sm font-medium text-destructive">Pareceres diferentes</p> : null}
                  <p className="text-sm text-muted-foreground">Arquivo: {message.fileName || "anexo sem nome"} · {aiStatusLabel(message.aiStatus)}</p>
                  {message.replyText ? <section><h2 className="mb-1 text-sm font-medium">Resposta do admin</h2><p className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{message.replyText}</p></section> : <p className="text-sm text-muted-foreground">Não foi encontrada resposta no mesmo tópico.</p>}
                  {message.aiStatus === "NEEDS_REVIEW" && message.studentMessageBody ? <section><h2 className="mb-1 text-sm font-medium">Mensagem do aluno para revisão</h2><p className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{message.studentMessageBody}</p></section> : null}
                  {message.aiStatus === "COMPLETED" ? (
                    <section className="rounded-md border p-3 text-sm">
                      <h2 className="font-medium">Resultado do worker de IA</h2>
                      <p className="mt-1">{message.aiSuggestedTitle || message.subject} · {message.aiDecision ? decisionLabel(message.aiDecision) : "sem parecer"}{message.aiSuggestedHours != null ? ` · ${message.aiSuggestedHours} h` : ""}</p>
                      {message.aiFeedback ? <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{message.aiFeedback}</p> : null}
                    </section>
                  ) : (message.aiStatus === "FAILED" || message.aiStatus === "NEEDS_REVIEW") && message.aiFeedback ? <p className="text-sm text-destructive">{message.aiFeedback}</p> : null}
                  <div className="flex flex-wrap gap-2">
                    <Button disabled={!message.humanDecision || !aiReady || busyId === message.id} onClick={() => message.humanDecision && save(message, message.humanDecision)}>
                      {message.humanDecision ? `Registrar parecer do e-mail: ${decisionLabel(message.humanDecision)}` : "Resposta sem parecer reconhecido"}
                    </Button>
                    <Button intent="tertiary" disabled={!aiReady || busyId === message.id} onClick={() => save(message, "APPROVED")}>Admin aprovou</Button>
                    <Button intent="tertiary" disabled={!aiReady || busyId === message.id} onClick={() => save(message, "REJECTED")}>Admin recusou</Button>
                  </div>
                </Card.Content>
              </Card>
            );
          })}
        </>
      )}
    </main>
  );
}

function decisionLabel(decision: string) {
  return decision === "APPROVED" ? "aprovado" : decision === "REJECTED" ? "recusado" : "pendente";
}

function aiStatusLabel(status: EvaluationMessage["aiStatus"]) {
  if (status === "QUEUED") return "na fila para análise";
  if (status === "PROCESSING") return "em análise";
  if (status === "FAILED") return "a análise falhou";
  if (status === "NEEDS_REVIEW") return "aguardando revisão das regras";
  return "análise concluída";
}

function Stat({ label, value }: { label: string; value: number }) {
  return <Card><Card.Content className="py-4"><p className="text-2xl font-semibold">{value}</p><p className="text-sm text-muted-foreground">{label}</p></Card.Content></Card>;
}
