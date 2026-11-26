// Route Handler: devolve o binário do arquivo (usado em <iframe>/<a href>).
import { db } from "@/lib/db";
import { runRoute } from "@/lib/server/action";
import { requireOwnerOrAdmin, requireSession } from "@/lib/server/auth";
import { notFound } from "@/lib/server/errors";
import { serveDriveFile } from "@/lib/server/files";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return runRoute("GET /api/files/internship-submission-file/[id]", async () => {
    await requireSession();
    const { id } = await context.params;

    const submissionFile = await db.internshipSubmissionFile.findUnique({
      where: { id },
      select: {
        fileId: true,
        fileUrl: true,
        submission: { select: { internship: { select: { userId: true } } } },
      },
    });
    if (!submissionFile) throw notFound("Arquivo não encontrado.");

    await requireOwnerOrAdmin(
      submissionFile.submission.internship.userId,
      "canManageEstagio",
    );

    return serveDriveFile(submissionFile, "versão do termo de estágio");
  });
}
