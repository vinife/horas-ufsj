"use client"

import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { parseAsString, useQueryState } from "nuqs"
import { Header } from "@/components/ds/header"
import { UploadCard } from "@/components/ds/uploadcard"
import { ExtensionCard } from "@/components/ds/extension-card"
import { InternshipCard } from "@/components/ds/internshipcard"
import type {
  StudentNotificationCounts,
  StudentNotificationTab,
} from "@/lib/schemas/student-notification.schema"

const TABS = [
  { id: "Complementar", label: "Complementar", notificationKey: "complementar" },
  { id: "Extensão", label: "Extensão", notificationKey: "extensao" },
  { id: "Estágio", label: "Estágio", notificationKey: "estagio" },
  // { id: "profile", label: "Perfil" },
] as const satisfies readonly {
  id: string
  label: string
  notificationKey: StudentNotificationTab
}[]

type TabId = (typeof TABS)[number]["id"]
const DEFAULT_TAB: TabId = "Complementar"

const NOTIFICATION_QUERY_KEY = ["student-notification-counts"] as const

async function fetchStudentNotificationCounts(): Promise<StudentNotificationCounts> {
  const res = await fetch("/api/student/notifications", {
    credentials: "include",
  })

  if (!res.ok) {
    throw new Error("Falha ao carregar novidades.")
  }

  const payload = (await res.json()) as Partial<StudentNotificationCounts>

  return {
    complementar: payload.complementar ?? 0,
    extensao: payload.extensao ?? 0,
    estagio: payload.estagio ?? 0,
  }
}

async function markStudentNotificationsSeen(tab: StudentNotificationTab) {
  const res = await fetch("/api/student/notifications", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tab }),
  })

  if (!res.ok) {
    throw new Error("Falha ao marcar novidades como vistas.")
  }
}

function isTabId(value: string): value is TabId {
  return TABS.some((tab) => tab.id === value)
}

export default function StudentDashboardLayout() {
  const [tabParam, setTabParam] = useQueryState(
    "tab",
    parseAsString.withDefault(DEFAULT_TAB),
  )
  const activeTabId: TabId = isTabId(tabParam) ? tabParam : DEFAULT_TAB
  const queryClient = useQueryClient()
  const markingSeenRef = React.useRef<StudentNotificationTab | null>(null)

  const { data: notificationCounts } = useQuery({
    queryKey: NOTIFICATION_QUERY_KEY,
    queryFn: fetchStudentNotificationCounts,
    refetchInterval: 60_000,
  })

  const tabsWithNotifications = React.useMemo(
    () =>
      TABS.map((tab) => ({
        ...tab,
        notificationCount: notificationCounts?.[tab.notificationKey] ?? 0,
      })),
    [notificationCounts],
  )

  // Abrir a aba conta como ter visto as novidades dela.
  const activeNotificationKey = TABS.find(
    (tab) => tab.id === activeTabId,
  )!.notificationKey
  const activeNotificationCount =
    notificationCounts?.[activeNotificationKey] ?? 0

  React.useEffect(() => {
    if (activeNotificationCount === 0) return
    if (markingSeenRef.current === activeNotificationKey) return

    markingSeenRef.current = activeNotificationKey
    markStudentNotificationsSeen(activeNotificationKey)
      .then(() => {
        queryClient.setQueryData<StudentNotificationCounts>(
          NOTIFICATION_QUERY_KEY,
          (prev) => (prev ? { ...prev, [activeNotificationKey]: 0 } : prev),
        )
      })
      .catch(() => {
        // Mantém o contador; uma nova tentativa ocorre no próximo refetch.
      })
      .finally(() => {
        markingSeenRef.current = null
      })
  }, [activeNotificationKey, activeNotificationCount, queryClient])

  React.useEffect(() => {
    if (!isTabId(tabParam)) {
      setTabParam(DEFAULT_TAB, { history: "replace" })
    }
  }, [tabParam, setTabParam])

  return (
    <div className="min-h-screen flex flex-col">
      <Header
        tabs={tabsWithNotifications}
        activeTabId={activeTabId}
        onTabChange={(id) => {
          if (!isTabId(id)) return
          setTabParam(id, { history: "push" })
        }}
        onLogout={() => {
          window.location.href = "/api/auth/signout"
        }}
      />

      <main className="flex-1 p-4">
        {activeTabId === "Complementar" && (
          <UploadCard
            title="Atividades Complementares"
            endpoint="/api/student/uploads/complementar"
          />
        )}

        {activeTabId === "Extensão" && <ExtensionCard title="Extensão" />}

        {activeTabId === "Estágio" && (
          <InternshipCard
            title="Estágio"
            endpoint="/api/student/internship"
          />
        )}

        {/* {activeTabId === "profile" && (
          <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
            Perfil do aluno (adicione os campos do perfil aqui).
          </div>
        )} */}
      </main>
    </div>
  )
}
