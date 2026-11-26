"use client";

import * as React from "react";
import Link from "next/link";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { ArrowLeft, Download, FilterX, ShieldCheck } from "lucide-react";
import { getAuditFacetsAction, listAuditEventsAction, verifyAuditChainAction } from "@/app/actions/admin/audit";
import { Button } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { notify } from "@/components/ds/feedback/notification";
import { ThemeToggle } from "@/components/ds/theme-toggle";
import { PageContainer, PageHeader } from "@/components/layout/page";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ActionError, unwrap } from "@/lib/action-result";
import { AUDIT_OUTCOME_LABELS, auditActionLabel, auditEntityLabel } from "@/lib/audit/labels";
import { AUDIT_OUTCOMES } from "@/lib/schemas/audit.schema";
import type { AuditEntry } from "@/lib/server/data/audit";
import { AuditDetailDialog } from "./audit-detail-dialog";
import { AuditOutcomeBadge, formatAuditDate, summarizeChanges } from "./audit-format";

const ALL = "__todos__";
const PAGE_SIZE = 25;

const filterParsers = {
  de: parseAsString.withDefault(""),
  ate: parseAsString.withDefault(""),
  pessoa: parseAsString.withDefault(""),
  acao: parseAsString.withDefault(""),
  tipo: parseAsString.withDefault(""),
  registro: parseAsString.withDefault(""),
  resultado: parseAsStringLiteral(AUDIT_OUTCOMES),
};

function FilterSelect({
  id,
  label,
  value,
  onChange,
  options,
  allLabel,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  allLabel: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value || ALL}
        onValueChange={(next) => {
          if (next === "") return; // Radix às vezes emite "" ao desmontar
          onChange(next === ALL ? "" : next);
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{allLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function useVerify() {
  const [verifying, setVerifying] = React.useState(false);
  const verify = async () => {
    setVerifying(true);
    try {
      const result = unwrap(await verifyAuditChainAction());
      if (result.ok) {
        notify.success(
          "Auditoria íntegra",
          result.checked === 0
            ? "Ainda não há registros."
            : `${result.checked} ${result.checked === 1 ? "registro conferido" : "registros conferidos"}, sem alterações.`,
        );
      } else {
        notify.error(
          "Auditoria com inconsistência",
          `O registro nº ${result.problem?.seq} não confere: ${result.problem?.detail} Avise a equipe de TI.`,
        );
      }
    } catch (error) {
      notify.error(
        "Não foi possível verificar a auditoria",
        error instanceof ActionError ? error.message : "Tente novamente em instantes.",
      );
    } finally {
      setVerifying(false);
    }
  };
  return { verify, verifying };
}

export function AuditPage() {
  const [filters, setFilters] = useQueryStates(filterParsers, { history: "replace" });
  const [entityDraft, setEntityDraft] = React.useState(filters.registro);
  const [selected, setSelected] = React.useState<AuditEntry | null>(null);
  const { verify, verifying } = useVerify();

  React.useEffect(() => setEntityDraft(filters.registro), [filters.registro]);

  const apiFilters = React.useMemo(
    () => ({
      from: filters.de || undefined,
      to: filters.ate || undefined,
      actorId: filters.pessoa || undefined,
      action: filters.acao || undefined,
      entityType: filters.tipo || undefined,
      entityId: filters.registro || undefined,
      outcome: filters.resultado ?? undefined,
    }),
    [filters],
  );

  const facets = useQuery({
    queryKey: ["audit-facets"],
    queryFn: async () => unwrap(await getAuditFacetsAction()),
    staleTime: 60_000,
  });

  const events = useInfiniteQuery({
    queryKey: ["audit-events", apiFilters],
    queryFn: async ({ pageParam }) =>
      unwrap(await listAuditEventsAction({ ...apiFilters, cursor: pageParam ?? undefined, limit: PAGE_SIZE })),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });

  const items = events.data?.pages.flatMap((page) => page.items) ?? [];
  const hasFilters = Object.values(apiFilters).some(Boolean);

  const exportHref = React.useMemo(() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(apiFilters)) if (value) params.set(key, value);
    const query = params.toString();
    return `/api/admin/audit/export${query ? `?${query}` : ""}`;
  }, [apiFilters]);

  const applyEntity = () => void setFilters({ registro: entityDraft.trim() });

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <Link href="/admin" className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden />
            Voltar para o painel
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <PageContainer className="max-w-6xl">
        <PageHeader
          title="Auditoria"
          description="Quem fez o quê no sistema, quando e de onde. Somente leitura: os registros não podem ser alterados nem apagados."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button intent="tertiary" className="gap-2" onClick={() => void verify()} disabled={verifying}>
                {verifying ? <Spinner className="size-4" /> : <ShieldCheck className="size-4" />}
                {verifying ? "Verificando…" : "Verificar integridade"}
              </Button>
              <Button asChild intent="secondary" className="gap-2">
                <a href={exportHref} download>
                  <Download className="size-4" />
                  Exportar CSV
                </a>
              </Button>
            </div>
          }
        />

        <Card>
          <Card.Content className="grid gap-4 pt-6 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="audit-from">De</Label>
              <Input id="audit-from" type="date" value={filters.de} max={filters.ate || undefined} onChange={(e) => void setFilters({ de: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="audit-to">Até</Label>
              <Input id="audit-to" type="date" value={filters.ate} min={filters.de || undefined} onChange={(e) => void setFilters({ ate: e.target.value })} />
            </div>
            <FilterSelect
              id="audit-actor"
              label="Pessoa"
              value={filters.pessoa}
              onChange={(value) => void setFilters({ pessoa: value })}
              allLabel="Todas"
              options={(facets.data?.actors ?? []).map((actor) => ({ value: actor.id, label: actor.label }))}
            />
            <FilterSelect
              id="audit-action"
              label="Ação"
              value={filters.acao}
              onChange={(value) => void setFilters({ acao: value })}
              allLabel="Todas"
              options={(facets.data?.actions ?? []).map((action) => ({ value: action, label: auditActionLabel(action) }))}
            />
            <FilterSelect
              id="audit-entity-type"
              label="Tipo de registro"
              value={filters.tipo}
              onChange={(value) => void setFilters({ tipo: value })}
              allLabel="Todos"
              options={(facets.data?.entityTypes ?? []).map((type) => ({ value: type, label: auditEntityLabel(type) }))}
            />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="audit-entity-id">Id do registro</Label>
              <Input
                id="audit-entity-id"
                value={entityDraft}
                placeholder="Ex.: id do certificado"
                onChange={(e) => setEntityDraft(e.target.value)}
                onBlur={applyEntity}
                onKeyDown={(e) => e.key === "Enter" && applyEntity()}
              />
            </div>
            <FilterSelect
              id="audit-outcome"
              label="Resultado"
              value={filters.resultado ?? ""}
              onChange={(value) => void setFilters({ resultado: (value || null) as (typeof AUDIT_OUTCOMES)[number] | null })}
              allLabel="Todos"
              options={AUDIT_OUTCOMES.map((outcome) => ({ value: outcome, label: AUDIT_OUTCOME_LABELS[outcome] }))}
            />
            <div className="flex items-end">
              <Button
                intent="tertiary"
                className="w-full gap-2"
                disabled={!hasFilters}
                onClick={() => void setFilters({ de: "", ate: "", pessoa: "", acao: "", tipo: "", registro: "", resultado: null })}
              >
                <FilterX className="size-4" />
                Limpar filtros
              </Button>
            </div>
          </Card.Content>
        </Card>

        <Card>
          <Card.Content className="p-0">
            {events.isPending ? (
              <div className="flex flex-col gap-2 p-4">
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : events.isError ? (
              <div className="flex flex-col items-start gap-3 p-6">
                <p className="text-sm text-muted-foreground">Não foi possível carregar a auditoria. Tente novamente em instantes.</p>
                <Button intent="tertiary" onClick={() => void events.refetch()}>
                  Tentar novamente
                </Button>
              </div>
            ) : items.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">
                {hasFilters ? "Nenhum registro com esses filtros." : "Nenhum registro ainda."}
              </p>
            ) : (
              <ul className="divide-y">
                {items.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(entry)}
                      className="grid w-full gap-1 px-4 py-3 text-left hover:bg-muted/40 sm:grid-cols-[10.5rem_minmax(0,1fr)_auto] sm:items-center sm:gap-4"
                    >
                      <span className="text-xs text-muted-foreground sm:text-sm">{formatAuditDate(entry.occurredAt)}</span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium">{auditActionLabel(entry.action)}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {entry.actorLabel}
                          {entry.entityType ? ` · ${auditEntityLabel(entry.entityType)}` : ""}
                          {entry.changes ? ` · ${summarizeChanges(entry.changes, 2)}` : ""}
                        </span>
                      </span>
                      <span className="justify-self-start sm:justify-self-end">
                        <AuditOutcomeBadge outcome={entry.outcome} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card.Content>
        </Card>

        {events.hasNextPage ? (
          <div className="flex justify-center">
            <Button intent="tertiary" onClick={() => void events.fetchNextPage()} disabled={events.isFetchingNextPage}>
              {events.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
            </Button>
          </div>
        ) : null}
      </PageContainer>

      <AuditDetailDialog entry={selected} onOpenChange={(open) => !open && setSelected(null)} />
    </div>
  );
}
