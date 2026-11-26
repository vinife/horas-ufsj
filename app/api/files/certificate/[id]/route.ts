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
  return runRoute("GET /api/files/certificate/[id]", async () => {
    await requireSession();
    const { id } = await context.params;

    const certificate = await db.certificate.findUnique({
      where: { id },
      select: {
        userId: true,
        fileId: true,
        fileUrl: true,
        certificatetype: true,
      },
    });
    if (!certificate) throw notFound("Arquivo não encontrado.");

    await requireOwnerOrAdmin(
      certificate.userId,
      certificate.certificatetype === "EXTENSAO"
        ? "canManageExtensao"
        : "canManageComplementar",
    );

    return serveDriveFile(certificate, "certificado");
  });
}
