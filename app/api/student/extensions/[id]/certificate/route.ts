// Mantido como Route Handler: o cliente envia via XMLHttpRequest para exibir
// o progresso do upload, o que Server Actions não suportam.
import { runRoute } from "@/lib/server/action";
import { requireStudent } from "@/lib/server/auth";
import {
  assertCanUploadExtensionCertificate,
  uploadExtensionCertificate,
} from "@/lib/server/services/extensions";
import { idSchema } from "@/lib/schemas/common.schema";
import { extensionCertificateUploadSchema } from "@/lib/schemas/extension.schema";
import { parseFormDataOrThrow, parseOrThrow } from "@/lib/validators/parse";
import { NextResponse } from "next/server";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return runRoute("POST /api/student/extensions/[id]/certificate", async () => {
    const session = await requireStudent();
    const { id } = await context.params;
    const projectId = parseOrThrow(idSchema, id, "Parâmetros de rota inválidos.");

    // Checa as pré-condições antes de ler o corpo (arquivo) da requisição.
    const project = await assertCanUploadExtensionCertificate(
      session.sub,
      projectId,
    );

    const { file } = parseFormDataOrThrow(
      extensionCertificateUploadSchema,
      await request.formData(),
    );
    const updated = await uploadExtensionCertificate(session, project, file);
    return NextResponse.json({ project: updated }, { status: 201 });
  });
}
