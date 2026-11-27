"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ds/button";
import { NotificationBadge } from "@/components/ds/badges/notification-badge";
import {
  ThemeIcon,
  ThemeToggle,
  useToggleTheme,
} from "@/components/ds/theme-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useAuth,
  type AuthStatus,
  type AuthUser,
} from "@/components/providers/auth-provider";
import { cn } from "@/lib/utils";
import { useHeaderResponsiveStage } from "@/components/layout/header/use-header-responsive-stage";
import { HistoryIcon, LogOutIcon, MoreHorizontalIcon } from "lucide-react";
import { CcompLogo } from "@/components/ds/logos";
import styles from "./header.module.css";

type HeaderTab = {
  id: string;
  label: string;
  /** Abreviação nas abas compactas (ex.: "Ex"). Padrão: 2 primeiras letras. */
  shortLabel?: string;
  notificationCount?: number;
  disabled?: boolean;
};

type HeaderProps = {
  tabs: HeaderTab[];
  activeTabId?: string;
  onTabChange?: (id: string) => void;
  onLogout?: () => void;
  className?: string;
};

type HeaderTabsListProps = {
  tabs: HeaderTab[];
  selectedTab?: string;
  onTabChange?: (id: string) => void;
  compact: boolean;
  /** Mobile: abas mais estreitas e contador sobreposto no canto da aba. */
  tight?: boolean;
  hidden?: boolean;
  listRef?: React.Ref<HTMLDivElement>;
};

function HeaderTabsList({
  tabs,
  selectedTab,
  onTabChange,
  compact,
  tight = false,
  hidden,
  listRef,
}: HeaderTabsListProps) {
  if (!selectedTab) return null;

  return (
    <Tabs
      value={selectedTab}
      onValueChange={(value) => onTabChange?.(value)}
      aria-hidden={hidden || undefined}
      className={cn(
        hidden && "pointer-events-none invisible absolute left-0 top-0",
      )}
    >
      <TabsList
        ref={listRef}
        className={cn(
          styles.list,
          // Respiro igual nos quatro lados (p-1 do TabsList); a altura vem dos
          // gatilhos (40px) e não do h-10 padrão.
          "h-auto items-center justify-center gap-1",
          compact ? tight && styles.tight : styles.full,
          tight && "gap-0.5",
        )}
      >
        {tabs.map((tab) => {
          const isActive = tab.id === selectedTab;
          const shortLabel = tab.shortLabel ?? tab.label.slice(0, 2);
          return (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              disabled={tab.disabled}
              aria-label={tab.label}
              title={compact && !isActive ? tab.label : undefined}
              className={styles.trigger}
            >
              {compact ? (
                <span
                  aria-hidden
                  className={cn(styles.morph, !isActive && styles.morphOpen)}
                >
                  <span>{shortLabel}</span>
                </span>
              ) : null}
              <span
                className={cn(
                  styles.morph,
                  (!compact || isActive) && styles.morphOpen,
                )}
              >
                <span>{tab.label}</span>
              </span>
              <NotificationBadge
                count={tab.notificationCount ?? 0}
                className={cn(
                  tight
                    ? "pointer-events-none absolute top-0 right-0 origin-top-right scale-75"
                    : cn(
                        "ms-2 self-center",
                        !isActive &&
                          (compact ? "hidden" : "hidden md:inline-flex"),
                      ),
                )}
              />
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}

/** Atalho para a trilha de auditoria (só com a permissão canViewAuditLog). */
function AuditLink({ hidden }: { hidden?: boolean }) {
  const { user } = useAuth();
  if (!user?.permissions?.canViewAuditLog) return null;
  return (
    <Button
      asChild
      intent="secondary"
      className="size-9 min-w-0 rounded-full p-0 bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <Link href="/admin/auditoria" aria-label="Auditoria" title="Auditoria" tabIndex={hidden ? -1 : undefined}>
        <HistoryIcon className="size-4" />
      </Link>
    </Button>
  );
}

/** "Maria (demo) da Silva Souza" → "Maria Souza". Sem nome, usa o e-mail. */
function shortDisplayName(user: AuthUser | null) {
  const words = (user?.name ?? "")
    .replace(/\([^)]*\)/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return user?.email ?? "";
  if (words.length === 1) return words[0];
  return `${words[0]} ${words[words.length - 1]}`;
}

function initials(displayName: string) {
  const words = displayName.split(/[\s@.]+/).filter(Boolean);
  const letters =
    words.length > 1
      ? words[0][0] + words[words.length - 1][0]
      : (words[0] ?? "?").slice(0, 2);
  return letters.toLocaleUpperCase("pt-BR");
}

/** Avatar com iniciais + nome curto e e-mail (nome completo no title). */
function UserIdentity({ user }: { user: AuthUser | null }) {
  const displayName = shortDisplayName(user);
  const fullName = user?.name?.trim();
  return (
    <div
      className="flex min-w-0 items-center gap-2.5 pe-1"
      title={[fullName, user?.email].filter(Boolean).join("\n")}
    >
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-xs font-semibold tracking-wide text-foreground"
      >
        {initials(displayName)}
      </span>
      <span className="flex min-w-0 max-w-44 flex-col leading-tight">
        <span className="truncate text-sm font-medium text-foreground">
          {displayName}
        </span>
        {user?.email && user.email !== displayName ? (
          <span className="truncate text-xs text-muted-foreground">
            {user.email}
          </span>
        ) : null}
      </span>
    </div>
  );
}

type HeaderRightFullProps = {
  authStatus: AuthStatus;
  authUser: AuthUser | null;
  onLogout?: () => void;
  hidden?: boolean;
  rootRef?: React.Ref<HTMLDivElement>;
};

function HeaderRightFull({
  authStatus,
  authUser,
  onLogout,
  hidden,
  rootRef,
}: HeaderRightFullProps) {
  return (
    <div
      ref={rootRef}
      aria-hidden={hidden || undefined}
      className={cn(
        "flex items-center gap-2 overflow-hidden justify-self-end",
        hidden
          ? "invisible absolute left-0 top-0 pointer-events-none"
          : styles.reveal,
      )}
    >
      {authStatus === "authed" && <UserIdentity user={authUser} />}
      <AuditLink hidden={hidden} />
      <ThemeToggle />

      <Button intent="secondary" className="min-w-24 gap-2" onClick={onLogout}>
        <LogOutIcon />
        Sair
      </Button>
    </div>
  );
}

type HeaderRightNoNameProps = {
  onLogout?: () => void;
  hidden?: boolean;
  rootRef?: React.Ref<HTMLDivElement>;
};

function HeaderRightNoName({
  onLogout,
  hidden,
  rootRef,
}: HeaderRightNoNameProps) {
  return (
    <div
      ref={rootRef}
      aria-hidden={hidden || undefined}
      className={cn(
        "flex items-center gap-2 overflow-hidden justify-self-end",
        hidden
          ? "invisible absolute left-0 top-0 pointer-events-none"
          : styles.reveal,
      )}
    >
      <AuditLink hidden={hidden} />
      <ThemeToggle />

      <Button intent="secondary" className="min-w-24 gap-2" onClick={onLogout}>
        <LogOutIcon />
        Sair
      </Button>
    </div>
  );
}

type HeaderRightMobileTriggerProps = {
  hidden?: boolean;
  rootRef?: React.Ref<HTMLButtonElement>;
};

function HeaderRightMobileTrigger({
  hidden,
  rootRef,
}: HeaderRightMobileTriggerProps) {
  return (
    <Button
      ref={rootRef}
      intent="secondary"
      tabIndex={hidden ? -1 : undefined}
      aria-hidden={hidden || undefined}
      className={cn(
        "size-10 min-w-0 justify-self-end rounded-full p-0 bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        hidden && "invisible absolute left-0 top-0 pointer-events-none",
      )}
      aria-label="Abrir menu"
    >
      <MoreHorizontalIcon className="size-5" />
    </Button>
  );
}

export function Header({
  tabs,
  activeTabId,
  onTabChange,
  onLogout,
  className,
}: HeaderProps) {
  const toggleTheme = useToggleTheme();
  const { status: authStatus, user: authUser } = useAuth();

  const headerRef = React.useRef<HTMLElement>(null);
  const logoRef = React.useRef<HTMLDivElement>(null);
  const tabsFullProbeRef = React.useRef<HTMLDivElement>(null);
  const tabsCompactProbeRef = React.useRef<HTMLDivElement>(null);
  const rightFullProbeRef = React.useRef<HTMLDivElement>(null);
  const rightNoNameProbeRef = React.useRef<HTMLDivElement>(null);
  const rightMobileProbeRef = React.useRef<HTMLButtonElement>(null);

  const safeTabs = tabs;
  const selectedTab = activeTabId ?? safeTabs[0]?.id;

  const { stage, ready } = useHeaderResponsiveStage({
    containerRef: headerRef,
    logoRef,
    tabsFullRef: tabsFullProbeRef,
    tabsCompactRef: tabsCompactProbeRef,
    rightFullRef: rightFullProbeRef,
    rightNoNameRef: rightNoNameProbeRef,
    rightMobileRef: rightMobileProbeRef,
    dependencies: [safeTabs, authUser?.name, authUser?.email],
  });

  return (
    <header
      ref={headerRef}
      data-ready={ready || undefined}
      className={cn(
        styles.root,
        // overflow-x-clip: as sondas de medição invisíveis (absolute) têm a
        // largura total das abas e, sem o clip, alargam a página no mobile.
        "relative grid w-full grid-cols-[1fr_auto_1fr] items-center overflow-x-clip border-b border-border bg-sidebar text-sidebar-foreground",
        "min-h-16 gap-4 px-4 py-3",
        // Mobile: colunas laterais só com a largura do conteúdo (logo e
        // menu), abas com o restante — tudo numa linha só.
        // Mobile: laterais iguais quando sobra espaço, para as abas ficarem no
        // centro exato da tela; sem espaço, cada lateral encolhe só até o
        // próprio conteúdo e as abas cedem. Margem de 16px = a do conteúdo.
        stage === "mobile" &&
          "grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] gap-3 px-4 max-[359px]:gap-2",
        className,
      )}
    >
      <div
        ref={logoRef}
        className="col-start-1 row-start-1 flex min-w-0 items-center gap-3 justify-self-start"
      >
        <CcompLogo className="size-8 shrink-0 max-[359px]:size-7" />
      </div>

      <div
        className={cn(
          styles.reveal,
          "flex items-center justify-center justify-self-center",
          // Em telas muito estreitas (< ~350px) as abas rolam por toque.
          stage === "mobile" &&
            "max-w-full min-w-0 overflow-x-auto scrollbar-none",
        )}
      >
        <HeaderTabsList
          tabs={safeTabs}
          selectedTab={selectedTab}
          onTabChange={onTabChange}
          compact={stage !== "full"}
          tight={stage === "mobile"}
        />
      </div>

      {(stage === "full" || stage === "compact-tabs") && (
        <HeaderRightFull
          authStatus={authStatus}
          authUser={authUser}
          onLogout={onLogout}
        />
      )}
      {stage === "compact-tabs-no-name" && (
        <HeaderRightNoName
          onLogout={onLogout}
        />
      )}
      {stage === "mobile" && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              intent="secondary"
              className={cn(
                styles.reveal,
                "col-start-3 row-start-1 -me-2.5 size-10 min-w-0 justify-self-end rounded-full p-0 bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
              )}
              aria-label="Abrir menu"
            >
              <MoreHorizontalIcon className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            {authStatus === "authed" ? (
              <>
                <div className="px-2 py-2">
                  <UserIdentity user={authUser} />
                </div>
                <DropdownMenuSeparator />
              </>
            ) : null}

            {authUser?.permissions?.canViewAuditLog ? (
              <DropdownMenuItem asChild>
                <Link href="/admin/auditoria">
                  <HistoryIcon />
                  Auditoria
                </Link>
              </DropdownMenuItem>
            ) : null}

            <DropdownMenuItem
              onSelect={(event) => {
                // Mantém o menu aberto para o usuário ver a troca.
                event.preventDefault();
                toggleTheme();
              }}
            >
              <ThemeIcon />
              <span className="dark:hidden">Tema escuro</span>
              <span className="hidden dark:inline">Tema claro</span>
            </DropdownMenuItem>

            {onLogout ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => onLogout()}
                >
                  <LogOutIcon />
                  Sair
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {/* Hidden measurement probes — always mounted so the next resize pass has fresh numbers */}
      <HeaderRightFull
        authStatus={authStatus}
        authUser={authUser}
        onLogout={onLogout}
        hidden
        rootRef={rightFullProbeRef}
      />
      <HeaderRightNoName
        onLogout={onLogout}
        hidden
        rootRef={rightNoNameProbeRef}
      />
      <HeaderRightMobileTrigger hidden rootRef={rightMobileProbeRef} />
      <HeaderTabsList
        tabs={safeTabs}
        selectedTab={selectedTab}
        onTabChange={undefined}
        compact={false}
        hidden
        listRef={tabsFullProbeRef}
      />
      <HeaderTabsList
        tabs={safeTabs}
        selectedTab={selectedTab}
        onTabChange={undefined}
        compact={true}
        hidden
        listRef={tabsCompactProbeRef}
      />
    </header>
  );
}
