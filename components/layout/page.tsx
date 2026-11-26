import * as React from "react";
import { cn } from "@/lib/utils";

type PageContainerProps = React.ComponentProps<"div"> & {
  /**
   * Ocupa a altura disponível (telas com tabela de rolagem interna).
   * O último filho deve usar `flex-1 min-h-0`.
   */
  fill?: boolean;
};

/**
 * Largura, respiro e ritmo vertical (gap-6) de toda página do painel.
 * Os filhos entram em cascata; use `key` por aba para repetir a entrada a
 * cada troca de aba (e não em refetch).
 */
export function PageContainer({
  fill = false,
  className,
  ...props
}: PageContainerProps) {
  return (
    <div
      className={cn(
        "stagger-children mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8",
        fill && "h-full min-h-0",
        className,
      )}
      {...props}
    />
  );
}

type PageHeaderProps = {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Ações primárias da página (ex.: "Novo projeto"). */
  actions?: React.ReactNode;
  /** Ajuda contextual (ex.: botão "Como funciona"). */
  help?: React.ReactNode;
  className?: string;
};

/**
 * Cabeçalho da página.
 *
 * Mobile:  título e ajuda na mesma linha (ajuda no canto superior direito),
 *          descrição abaixo e ações em largura total por último.
 * Desktop: título e descrição à esquerda; ajuda e ações juntas à direita,
 *          alinhadas à base do bloco, com a ação principal por último.
 *
 * Grid de áreas para cada elemento existir uma vez só no DOM.
 */
export function PageHeader({
  title,
  description,
  actions,
  help,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2",
        "[grid-template-areas:'title_help'_'desc_desc'_'actions_actions']",
        "sm:items-end",
        // Só cria a coluna de ações quando ela existe; uma coluna vazia ainda
        // somaria o gap e afastaria a ajuda da borda direita.
        actions
          ? "sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:[grid-template-areas:'title_help_actions'_'desc_help_actions']"
          : "sm:[grid-template-areas:'title_help'_'desc_help']",
        className,
      )}
    >
      <h1 className="text-xl font-semibold tracking-tight text-foreground [grid-area:title] sm:me-4 sm:text-2xl">
        {title}
      </h1>
      {description ? (
        <p className="mt-1 max-w-prose text-sm text-muted-foreground [grid-area:desc]">
          {description}
        </p>
      ) : null}
      {help ? (
        // Mobile: centralizada na linha do título (h1 de 28px vs botão de 36px)
        // e puxada 8px para a direita, para o ícone alinhar com a margem.
        <div className="-my-1 -me-2 flex [grid-area:help] sm:my-0 sm:me-0">
          {help}
        </div>
      ) : null}
      {actions ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 [grid-area:actions] max-sm:*:flex-1 sm:mt-0">
          {actions}
        </div>
      ) : null}
    </header>
  );
}
