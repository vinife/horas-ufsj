"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { parseAsString, useQueryState } from "nuqs";
import { AdminCard } from "@/components/features/complementar/complementar-admin-card";
import { Button } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { ExtensionAdminCard } from "@/components/features/extensao/extension-admin-card";
import { Header } from "@/components/layout/header/header";
import { PageContainer, PageHeader } from "@/components/layout/page";
import { InternshipAdminCard } from "@/components/features/estagio/internship-admin-card";
import { UsersCard } from "@/components/features/usuarios/users-card";
import { Skeleton } from "@/components/ui/skeleton";
import { getAdminNotificationCountsAction } from "@/app/actions/admin/notifications";
import { signOutAction } from "@/app/actions/auth";
import { unwrap } from "@/lib/action-result";
import { useAuth } from "@/components/providers/auth-provider";
import { EmailImportPanel } from "@/components/features/email-rules/email-import-panel";

const TABS = [
  {
    id: "Complementar",
    label: "Complementar",
    shortLabel: "Co",
    permission: "canManageComplementar",
    notificationKey: "complementar",
  },
  {
    id: "Extensão",
    label: "Extensão",
    shortLabel: "Ex",
    permission: "canManageExtensao",
    notificationKey: "extensao",
  },
  {
    id: "Estágio",
    label: "Estágio",
    shortLabel: "Es",
    permission: "canManageEstagio",
    notificationKey: "estagio",
  },
  {
    id: "Usuarios",
    label: "Usuários",
    shortLabel: "Us",
    permission: "canManageUsers",
    notificationKey: "usuarios",
  },
] as const;

type TabId = (typeof TABS)[number]["id"];
type PermissionKey = (typeof TABS)[number]["permission"];

const NOTIFICATION_QUERY_KEY = ["admin-notification-counts"] as const;

/** Última aba aberta, para voltar a ela ao retornar da auditoria/configurações. */
const LAST_TAB_STORAGE_KEY = "admin:last-tab";

function readLastTab(): string | null {
  try {
    return window.localStorage.getItem(LAST_TAB_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveLastTab(tab: TabId) {
  try {
    window.localStorage.setItem(LAST_TAB_STORAGE_KEY, tab);
  } catch {
    // Sem armazenamento (janela anônima, bloqueio): só não lembra a aba.
  }
}

function isTabId(value: string): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

function normalizeTabParam(
  value: string,
  allowedTabIds: TabId[],
): TabId | null {
  if (allowedTabIds.length === 0) return null;

  if (value === "Alunos" || value === "Funcionarios") {
    return allowedTabIds.includes("Usuarios") ? "Usuarios" : allowedTabIds[0];
  }
  if (isTabId(value) && allowedTabIds.includes(value)) return value;
  return allowedTabIds[0];
}

export default function AdminDashboardPage() {
  const { status: authStatus, user: authUser } = useAuth();
  // Sem `?tab=` (ex.: "Voltar para o painel"), abre a última aba usada.
  const [tabQuery, setTabParam] = useQueryState("tab", parseAsString);
  // Lida só depois de montar (no servidor não há localStorage); até lá,
  // `undefined` = ainda não sabemos qual aba abrir.
  const [lastTab, setLastTab] = React.useState<string | null | undefined>(
    undefined,
  );
  React.useEffect(() => {
    setLastTab(readLastTab());
  }, []);
  const waitingLastTab = tabQuery === null && lastTab === undefined;
  const tabParam = tabQuery ?? lastTab ?? "Complementar";

  const { data: notificationCounts } = useQuery({
    queryKey: NOTIFICATION_QUERY_KEY,
    queryFn: async () => unwrap(await getAdminNotificationCountsAction()),
    enabled:
      authStatus === "authed" &&
      authUser?.role === "admin" &&
      authUser.hasAnyAdminPermission,
    refetchInterval: 60_000,
  });

  const allowedTabs = React.useMemo(() => {
    if (authStatus !== "authed" || authUser?.role !== "admin") return [];

    return TABS.filter(
      (tab) => authUser.permissions[tab.permission as PermissionKey],
    );
  }, [authStatus, authUser]);

  const allowedTabIds = React.useMemo(
    () => allowedTabs.map((tab) => tab.id),
    [allowedTabs],
  );
  const tabsWithNotifications = React.useMemo(
    () =>
      allowedTabs.map((tab) => ({
        ...tab,
        notificationCount: notificationCounts?.[tab.notificationKey] ?? 0,
      })),
    [allowedTabs, notificationCounts],
  );
  const activeTabId = waitingLastTab
    ? null
    : normalizeTabParam(tabParam, allowedTabIds);

  const showNoPermissionMessage =
    authStatus === "authed" &&
    authUser?.role === "admin" &&
    !authUser.hasAnyAdminPermission;

  React.useEffect(() => {
    if (activeTabId && tabQuery !== activeTabId) {
      setTabParam(activeTabId, { history: "replace" });
    }
  }, [tabQuery, activeTabId, setTabParam]);

  React.useEffect(() => {
    if (activeTabId) saveLastTab(activeTabId);
  }, [activeTabId]);

  return (
    <div className="h-dvh flex flex-col">
      <Header
        tabs={tabsWithNotifications}
        activeTabId={activeTabId ?? undefined}
        onTabChange={(id) => {
          if (!isTabId(id) || !allowedTabIds.includes(id)) return;
          setTabParam(id, { history: "push" });
        }}
        onLogout={() => {
          void signOutAction();
        }}
      />
      <main className="flex-1 min-h-0">
        <PageContainer key={activeTabId ?? "none"} fill>
          {authStatus === "loading" ? (
            <>
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-9 w-full sm:max-w-sm" />
              <Skeleton className="min-h-0 w-full flex-1 rounded-xl" />
            </>
          ) : null}

          {showNoPermissionMessage ? (
            <>
              <PageHeader
                title="Acesso administrativo pendente"
                description="Sua conta ainda não tem permissão em nenhuma área. Peça acesso a um responsável."
              />
              <Card>
                <Card.Header>
                  <Card.Title>Quem pode liberar seu acesso</Card.Title>
                </Card.Header>
                <Card.Content className="text-sm">
                  {authUser.responsibleEmails.length > 0 ? (
                    <ul className="flex flex-col gap-1.5">
                      {authUser.responsibleEmails.map((email) => (
                        <li key={email} className="text-foreground">
                          {email}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground">
                      Ainda não há responsáveis cadastrados com acesso ao
                      controle de usuários.
                    </p>
                  )}
                </Card.Content>
              </Card>
            </>
          ) : null}

          {authStatus === "authed" &&
          authUser?.role === "admin" &&
          allowedTabs.length === 0 &&
          authUser.permissions.canViewAuditLog ? (
            <PageHeader
              title="Auditoria"
              description="Sua conta tem acesso à trilha de auditoria do sistema."
              actions={
                <Button asChild>
                  <Link href="/admin/auditoria">Abrir auditoria</Link>
                </Button>
              }
            />
          ) : null}

          {activeTabId === "Complementar" && (
            <div className="flex min-h-0 flex-col gap-3">
              {authUser?.permissions.canManageComplementar ? <EmailImportPanel modality="COMPLEMENTAR" /> : null}
              {authUser?.provider !== "demo" && authUser?.permissions.canManageComplementar ? (
                <div className="flex justify-end">
                  <Button asChild intent="tertiary">
                    <Link href="/admin/avaliacao-ia">Avaliar respostas da IA</Link>
                  </Button>
                </div>
              ) : null}
              <AdminCard title="Atividades complementares" uploadType="complementar" />
            </div>
          )}
          {activeTabId === "Extensão" && (
            <div className="flex min-h-0 flex-col gap-3">
              {authUser?.permissions.canManageExtensao ? <EmailImportPanel modality="EXTENSAO" /> : null}
              <ExtensionAdminCard title="Projetos de extensão" />
            </div>
          )}
          {activeTabId === "Estágio" && (
            <div className="flex min-h-0 flex-col gap-3">
              {authUser?.permissions.canManageEstagio ? <EmailImportPanel modality="ESTAGIO" /> : null}
              <InternshipAdminCard title="Estágios" />
            </div>
          )}
          {activeTabId === "Usuarios" && <UsersCard title="Usuários" />}
        </PageContainer>
      </main>
    </div>
  );
}
