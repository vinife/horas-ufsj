// Mantido como Route Handler: o cliente envia via XMLHttpRequest para exibir
// o progresso do upload, o que Server Actions não suportam.
import { runRoute } from "@/lib/server/action";
import { requireStudent } from "@/lib/server/auth";
import { createStudentUpload } from "@/lib/server/services/uploads";
import { uploadFormDataSchema } from "@/lib/schemas/upload.schema";
import { parseFormDataOrThrow } from "@/lib/validators/parse";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  return runRoute("POST /api/student/uploads/complementar", async () => {
    const session = await requireStudent();
    const input = parseFormDataOrThrow(
      uploadFormDataSchema,
      await request.formData(),
    );
    const file = await createStudentUpload(session, input);
    return NextResponse.json({ file }, { status: 201 });
  });
}
