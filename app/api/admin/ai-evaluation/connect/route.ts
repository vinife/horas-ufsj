import { NextResponse } from "next/server";
import { createGmailAuthorizationUrl, isAiEmailEvaluationEnabled } from "@/lib/server/services/ai-email-evaluation";
import { runRoute } from "@/lib/server/action";

export async function GET() {
  return runRoute("GET /api/admin/ai-evaluation/connect", async () => {
    if (!isAiEmailEvaluationEnabled()) return NextResponse.json({ error: "Ferramenta desativada." }, { status: 404 });
    return NextResponse.redirect(await createGmailAuthorizationUrl());
  });
}
