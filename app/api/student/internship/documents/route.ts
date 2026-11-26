// Mantido como Route Handler: o cliente envia via XMLHttpRequest para exibir
// o progresso do upload, o que Server Actions não suportam.
import { runRoute } from "@/lib/server/action";
import { requireStudent } from "@/lib/server/auth";
import {
  findInternshipForDocumentUpload,
  uploadInternshipDocument,
} from "@/lib/server/services/internships";
import { internshipDocumentUploadSchema } from "@/lib/schemas/internship-document.schema";
import { parseFormDataOrThrow } from "@/lib/validators/parse";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  return runRoute("POST /api/student/internship/documents", async () => {
    const session = await requireStudent();
    const internship = await findInternshipForDocumentUpload(session.sub);

    const { kind, file } = parseFormDataOrThrow(
      internshipDocumentUploadSchema,
      await request.formData(),
    );
    const document = await uploadInternshipDocument(
      session,
      internship,
      kind,
      file,
    );
    return NextResponse.json({ document }, { status: 201 });
  });
}
