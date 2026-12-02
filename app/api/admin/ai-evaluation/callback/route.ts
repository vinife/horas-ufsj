import { NextResponse } from "next/server";
import { finishGmailAuthorization, isAiEmailEvaluationEnabled } from "@/lib/server/services/ai-email-evaluation";
import { runRoute } from "@/lib/server/action";

export async function GET(request: Request) {
  return runRoute("GET /api/admin/ai-evaluation/callback", async () => {
    if (!isAiEmailEvaluationEnabled()) return NextResponse.redirect(new URL("/admin", request.url));
    try {
      const email = await finishGmailAuthorization(request);
      const target = new URL("/admin/avaliacao-ia", request.url);
      target.searchParams.set("connected", email);
      return NextResponse.redirect(target);
    } catch {
      const target = new URL("/admin/avaliacao-ia", request.url);
      target.searchParams.set("error", "gmail");
      return NextResponse.redirect(target);
    }
  });
}
