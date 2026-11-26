"use client";

import * as React from "react";
import { CheckCircle2, PlugZap, XCircle } from "lucide-react";
import {
  getConnectionTestResultAction,
  startConnectionTestAction,
} from "@/app/actions/admin/settings";
import { Button } from "@/components/ds/button";
import { Spinner } from "@/components/ui/spinner";
import { ActionError, unwrap } from "@/lib/action-result";
import { cn } from "@/lib/utils";

const POLL_INTERVAL_MS = 1_000;
const TIMEOUT_MS = 20_000;

export type ConnectionTestStatus =
  | { state: "idle" }
  | { state: "running" }
  | { state: "done"; ok: boolean; message: string };

type TestInput =
  | { kind: "smtp"; value: unknown }
  | { kind: "inbox"; modality: string; value: unknown };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * "Testar conexão": enfileira o teste com os valores do formulário (ainda
 * não salvos) e acompanha o resultado do mail-worker por até 20 s.
 */
export function useConnectionTest() {
  const [status, setStatus] = React.useState<ConnectionTestStatus>({ state: "idle" });
  const runId = React.useRef(0);

  React.useEffect(() => () => void (runId.current += 1), []);

  const run = React.useCallback(async (input: TestInput) => {
    const id = ++runId.current;
    setStatus({ state: "running" });
    try {
      const { jobId } = unwrap(await startConnectionTestAction(input));
      const deadline = Date.now() + TIMEOUT_MS;
      while (Date.now() < deadline) {
        await wait(POLL_INTERVAL_MS);
        if (runId.current !== id) return;
        const result = unwrap(await getConnectionTestResultAction(jobId));
        if (result.state === "done") {
          setStatus({ state: "done", ...result.result });
          return;
        }
      }
      setStatus({
        state: "done",
        ok: false,
        message: "O mail-worker não respondeu em 20 segundos. Confira se ele está em execução (aba Status).",
      });
    } catch (error) {
      if (runId.current !== id) return;
      setStatus({
        state: "done",
        ok: false,
        message: error instanceof ActionError ? error.message : "Não foi possível iniciar o teste.",
      });
    }
  }, []);

  const reset = React.useCallback(() => setStatus({ state: "idle" }), []);

  return { status, run, reset };
}

export function ConnectionTestButton({
  status,
  onTest,
  label = "Testar conexão",
}: {
  status: ConnectionTestStatus;
  onTest: () => void;
  label?: string;
}) {
  const running = status.state === "running";
  return (
    <Button type="button" intent="secondary" className="gap-2" disabled={running} onClick={onTest}>
      {running ? <Spinner className="size-4" /> : <PlugZap className="size-4" />}
      {running ? "Testando…" : label}
    </Button>
  );
}

export function ConnectionTestResult({ status }: { status: ConnectionTestStatus }) {
  if (status.state !== "done") return null;
  const Icon = status.ok ? CheckCircle2 : XCircle;
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
        status.ok
          ? "border-status-approved/30 bg-status-approved/10 text-status-approved-text"
          : "border-status-denied/30 bg-status-denied/10 text-status-denied-text",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="break-words">{status.message}</span>
    </div>
  );
}
