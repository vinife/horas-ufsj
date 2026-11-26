import "server-only";

import { getDriveFileIdFromUrl, streamDriveFile } from "@/lib/drive";
import { NextResponse } from "next/server";
import { DomainError } from "./errors";
import { createLogger } from "@/lib/logger";

const log = createLogger("Files");

/**
 * Faz streaming de um arquivo do Google Drive pela conta de serviço. A
 * autorização deve ter sido feita pelo chamador.
 */
export async function serveDriveFile(
  file: { fileId: string | null; fileUrl: string },
  logLabel: string,
): Promise<Response> {
  const fileId = file.fileId || getDriveFileIdFromUrl(file.fileUrl);
  if (!fileId) {
    throw new DomainError(
      "Arquivo sem referência válida no Google Drive.",
      500,
    );
  }

  try {
    return await streamDriveFile(fileId);
  } catch (error) {
    log.error("Falha ao baixar arquivo do Drive", { arquivo: logLabel, error });
    return NextResponse.json(
      { error: "Não foi possível carregar o arquivo." },
      { status: 502 },
    );
  }
}
