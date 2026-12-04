import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/server/data/session";
import { getCurrentSession } from "@/lib/server/auth";
import { getAiEmailEvaluationData, isAiEmailEvaluationEnabled } from "@/lib/server/services/ai-email-evaluation";
import { AiEmailEvaluation } from "@/components/features/ai-evaluation/ai-email-evaluation";

export const dynamic = "force-dynamic";

export default async function AiEvaluationPage() {
  const session = await getCurrentSession();
  if (!session) redirect("/api/auth/session/clear");
  if (session.provider === "demo") redirect("/admin");

  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/session/clear");
  if (user.role !== "admin" || user.accessStatus !== "APPROVED" || !user.permissions.canManageComplementar) redirect("/admin");

  const enabled = isAiEmailEvaluationEnabled();
  const data = enabled ? await getAiEmailEvaluationData() : { connectedEmail: null, messages: [], reviews: [] };
  return <AiEmailEvaluation enabled={enabled} data={data} />;
}
