import { createReadStream } from "node:fs";
import { getDriveClient, removeFileFromDrive } from "@/lib/drive";
import { parseBackupFileName, type BackupEntry } from "./retention";

/**
 * Cópia dos backups num Shared Drive (BACKUP_DRIVE_FOLDER_ID), pela conta de
 * serviço do sistema. O escopo `drive.file` só enxerga o que a própria conta
 * criou — ou seja, os backups —, então listar/apagar não toca em mais nada.
 * Só arquivos CRIPTOGRAFADOS vão para o Drive.
 */

export type DriveBackup = BackupEntry & { id: string };

export async function uploadBackupToDrive(folderId: string, filePath: string, name: string) {
  const drive = await getDriveClient();
  const created = await drive.files.create({
    requestBody: { name, parents: [folderId], mimeType: "application/octet-stream" },
    media: { mimeType: "application/octet-stream", body: createReadStream(filePath) },
    supportsAllDrives: true,
    fields: "id, name, size",
  });
  return created.data;
}

export async function listDriveBackups(folderId: string): Promise<DriveBackup[]> {
  const drive = await getDriveClient();
  const result: DriveBackup[] = [];
  let pageToken: string | undefined;
  do {
    const page = await drive.files.list({
      q: `'${folderId.replace(/'/g, "")}' in parents and trashed = false and name contains 'horas-'`,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      fields: "nextPageToken, files(id, name)",
      pageSize: 1000,
      pageToken,
    });
    for (const file of page.data.files ?? []) {
      const createdAt = file.name ? parseBackupFileName(file.name) : null;
      if (file.id && file.name && createdAt) result.push({ id: file.id, name: file.name, createdAt });
    }
    pageToken = page.data.nextPageToken ?? undefined;
  } while (pageToken);
  return result;
}

export async function removeDriveBackup(fileId: string) {
  const drive = await getDriveClient();
  await removeFileFromDrive(drive, fileId);
}
