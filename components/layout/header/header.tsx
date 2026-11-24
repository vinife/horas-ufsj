"use client";

import * as React from "react";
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
import { LogOutIcon, MoreHorizontalIcon } from "lucide-react";
import Image from "next/image";
import styles from "./header.module.css";

type HeaderTab = {
  id: string;
  label: string;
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
          "items-center gap-1 justify-center px-1.5",
          !compact && styles.tabsFull,
          tight && "gap-0.5 px-1",
        )}
      >
        {tabs.map((tab) => {
          const isActive = tab.id === selectedTab;
          return (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              disabled={tab.disabled}
              className={cn(
                styles.trigger,
                isActive ? styles.triggerActive : styles.triggerInactive,
                // `!` vence os seletores `:not(#x)` do CSS module.
                tight &&
                  (isActive
                    ? "px-3! text-[13px] max-[359px]:px-2! max-[359px]:text-xs"
                    : "w-9! max-[359px]:w-8!"),
              )}
            >
              <span
                className={cn(
                  styles.avatar,
                  isActive ? styles.avatarActive : styles.avatarInactive,
                  // Na aba ativa o avatar colapsa para largura 0, mas a borda
                  // (2px) e o gap do flex (0.5rem) ainda empurravam o rótulo
                  // para a direita. `!` vence o CSS module (fora de @layer).
                  isActive && "border-0! -me-2!",
                )}
                aria-hidden
              >
                {tab.label[0]}
              </span>

              <span
                className={cn(
                  styles.label,
                  isActive ? styles.labelActive : styles.labelInactive,
                )}
              >
                {tab.label}
              </span>
              <NotificationBadge
                count={tab.notificationCount ?? 0}
                className={cn(
                  tight
                    ? "pointer-events-none absolute top-0 right-0 origin-top-right scale-75"
                    : cn(
                        "self-center",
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
        hidden && "invisible absolute left-0 top-0 pointer-events-none",
      )}
    >
      {authStatus === "authed" && (
        <span className="max-w-32 truncate text-sm text-muted-foreground">
          {authUser?.name ?? authUser?.email}
        </span>
      )}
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
        hidden && "invisible absolute left-0 top-0 pointer-events-none",
      )}
    >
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
        "size-10 min-w-0 justify-self-end rounded-full p-0",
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

  const stage = useHeaderResponsiveStage({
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
      className={cn(
        // overflow-x-clip: as sondas de medição invisíveis (absolute) têm a
        // largura total das abas e, sem o clip, alargam a página no mobile.
        "relative grid w-full grid-cols-[1fr_auto_1fr] items-center overflow-x-clip border-b border-border bg-sidebar text-sidebar-foreground",
        "min-h-16 gap-4 px-4 py-3",
        // Mobile: colunas laterais só com a largura do conteúdo (logo e
        // menu), abas com o restante — tudo numa linha só.
        stage === "mobile" &&
          "grid-cols-[auto_minmax(0,1fr)_auto] gap-2 px-3 max-[359px]:gap-1.5 max-[359px]:px-2",
        className,
      )}
    >
      <div
        ref={logoRef}
        className="col-start-1 row-start-1 flex min-w-0 items-center gap-3 justify-self-start"
      >
        <Image
          src="/Ccomp.png"
          alt="Logo"
          width={32}
          height={32}
          className="size-8 object-cover max-[359px]:size-7"
        />
      </div>

      <div
        className={cn(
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
              className="col-start-3 row-start-1 size-10 min-w-0 justify-self-end rounded-full p-0"
              aria-label="Abrir menu"
            >
              <MoreHorizontalIcon className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            {authStatus === "authed" ? (
              <>
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-medium">
                    {authUser?.name ?? authUser?.email}
                  </p>
                  {authUser?.name && authUser?.email ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {authUser.email}
                    </p>
                  ) : null}
                </div>
                <DropdownMenuSeparator />
              </>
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
