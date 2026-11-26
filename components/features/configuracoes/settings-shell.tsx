"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import {
  Activity,
  ArrowLeft,
  Clock,
  FileText,
  History,
  Inbox,
  Send,
  type LucideIcon,
} from "lucide-react";
import { ThemeToggle } from "@/components/ds/theme-toggle";
import { PageContainer, PageHeader } from "@/components/layout/page";
import { cn } from "@/lib/utils";
import { HoursForm } from "./hours-form";
import { InboxForms } from "./inbox-forms";
import { MailStatusPanel } from "./mail-status";
import { SettingsAudit } from "./settings-audit";
import { SmtpForm } from "./smtp-form";
import { SystemStatusPanel } from "./system-status";
import { TemplatesForm } from "./templates-form";
import { UnsavedChangesProvider, useUnsavedChanges } from "./unsaved-changes";

const SECTIONS = ["envio", "caixas", "templates", "horas", "status", "auditoria"] as const;
type Section = (typeof SECTIONS)[number];

type NavItem = { id: Section; label: string; icon: LucideIcon; description: string };

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "E-mail",
    items: [
      { id: "envio", label: "Envio", icon: Send, description: "Servidor SMTP usado para as notificações." },
      { id: "caixas", label: "Caixas de entrada", icon: Inbox, description: "Caixas lidas para importar certificados enviados por e-mail." },
      { id: "templates", label: "Templates", icon: FileText, description: "Assunto e texto de cada e-mail enviado pelo sistema." },
    ],
  },
  {
    group: "Horas",
    items: [
      { id: "horas", label: "Limites de horas", icon: Clock, description: "Totais exigidos e como cada tipo de atividade complementar é contado." },
    ],
  },
  {
    group: "Sistema",
    items: [
      { id: "status", label: "Status", icon: Activity, description: "Situação dos serviços, do backup e das filas." },
      { id: "auditoria", label: "Auditoria", icon: History, description: "Histórico de alterações nas configurações." },
    ],
  },
];

const ALL_ITEMS = NAV.flatMap((group) => group.items);

function StatusSection() {
  return (
    <div className="flex flex-col gap-6">
      <SystemStatusPanel />
      <MailStatusPanel />
    </div>
  );
}

const SECTION_CONTENT: Record<Section, React.ComponentType> = {
  envio: SmtpForm,
  caixas: InboxForms,
  templates: TemplatesForm,
  horas: HoursForm,
  status: StatusSection,
  auditoria: SettingsAudit,
};

function SettingsNav({
  active,
  onSelect,
}: {
  active: Section;
  onSelect: (section: Section) => void;
}) {
  return (
    <nav aria-label="Seções das configurações">
      {/* Mobile: lista horizontal rolável */}
      <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:hidden">
        {ALL_ITEMS.map((item) => (
          <li key={item.id} className="shrink-0">
            <button
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={active === item.id ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                active === item.id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
              )}
            >
              <item.icon className="size-4" aria-hidden />
              {item.label}
            </button>
          </li>
        ))}
      </ul>

      {/* Desktop: navegação lateral por grupos */}
      <div className="hidden flex-col gap-5 lg:flex">
        {NAV.map((group) => (
          <div key={group.group} className="flex flex-col gap-1">
            <p className="px-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {group.group}
            </p>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    aria-current={active === item.id ? "page" : undefined}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors",
                      active === item.id ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <item.icon className="size-4" aria-hidden />
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

function SettingsLayout() {
  const router = useRouter();
  const { confirmDiscard } = useUnsavedChanges();
  const [section, setSection] = useQueryState(
    "secao",
    parseAsStringLiteral(SECTIONS).withDefault("envio"),
  );
  const current = ALL_ITEMS.find((item) => item.id === section) ?? ALL_ITEMS[0];
  const Content = SECTION_CONTENT[current.id];

  const select = (next: Section) => {
    if (next === section || !confirmDiscard()) return;
    void setSection(next);
  };

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <Link
            href="/admin?tab=Usuarios"
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
            onClick={(event) => {
              event.preventDefault();
              if (confirmDiscard()) router.push("/admin?tab=Usuarios");
            }}
          >
            <ArrowLeft className="size-4" aria-hidden />
            Voltar para o painel
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:px-8">
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <h1 className="mb-4 hidden text-lg font-semibold lg:block">Configurações</h1>
          <SettingsNav active={current.id} onSelect={select} />
        </aside>
        <PageContainer key={current.id} className="max-w-none px-0 py-0 sm:px-0 lg:px-0">
          <PageHeader title={current.label} description={current.description} />
          <Content />
        </PageContainer>
      </div>
    </div>
  );
}

export function SettingsShell() {
  return (
    <UnsavedChangesProvider>
      <SettingsLayout />
    </UnsavedChangesProvider>
  );
}
