import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SettingsShell } from "@/components/features/configuracoes/settings-shell";
import { AuthProvider } from "@/components/providers/auth-provider";
import { Spinner } from "@/components/ui/spinner";
import { getCurrentUser } from "@/lib/server/data/session";

export const metadata: Metadata = { title: "Configurações — Horas UFSJ" };

/**
 * Configurações do sistema. Esta checagem só decide o que renderizar: cada
 * Server Action da página exige `canManageUsers` de novo (requireAdmin).
 */
export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?callbackUrl=/admin/configuracoes");
  if (user.role !== "admin") redirect("/student");
  if (user.accessStatus !== "APPROVED" || !user.permissions.canManageUsers) redirect("/admin");

  return (
    <AuthProvider user={user}>
      <Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center">
            <Spinner className="size-6 text-muted-foreground" />
          </div>
        }
      >
        <SettingsShell />
      </Suspense>
    </AuthProvider>
  );
}
