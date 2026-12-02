import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthProvider } from "@/components/providers/auth-provider";
import { Spinner } from "@/components/ui/spinner";
import { getCurrentUser } from "@/lib/server/data/session";
import StudentDashboardLayout from "./StudentDashboardLayout";

export default async function StudentPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/session/clear");
  if (user.role !== "student") redirect("/admin");

  return (
    <AuthProvider user={user}>
      <Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center">
            <Spinner className="size-6 text-muted-foreground" />
          </div>
        }
      >
        <StudentDashboardLayout />
      </Suspense>
    </AuthProvider>
  );
}
