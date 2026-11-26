import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuditPage } from "@/components/features/auditoria/audit-page";
import { AuthProvider } from "@/components/providers/auth-provider";
import { Spinner } from "@/components/ui/spinner";
import { getCurrentUser } from "@/lib/server/data/session";

export const metadata: Metadata = { title: "Auditoria — Horas UFSJ" };

/**
 * Trilha de auditoria (somente leitura). Esta checagem só decide o que
 * renderizar: cada Server Action e a exportação exigem `canViewAuditLog`
 * de novo (requireAdmin).
 */
export default async function AuditoriaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?callbackUrl=/admin/auditoria");
  if (user.role !== "admin") redirect("/student");
  if (user.accessStatus !== "APPROVED" || !user.permissions.canViewAuditLog) redirect("/admin");

  return (
    <AuthProvider user={user}>
      <Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center">
            <Spinner className="size-6 text-muted-foreground" />
          </div>
        }
      >
        <AuditPage />
      </Suspense>
    </AuthProvider>
  );
}
