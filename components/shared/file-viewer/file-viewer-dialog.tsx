"use client";

import { FileViewer } from "@/components/shared/file-viewer/file-viewer";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type FileViewerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fileUrl: string;
  fileName?: string;
};

export function FileViewerDialog({
  open,
  onOpenChange,
  fileUrl,
  fileName,
}: FileViewerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Mobile: tela cheia, o arquivo ocupa todo o espaço que sobra.
          sm+: diálogo centralizado com altura fixa. */}
      <DialogContent className="flex flex-col max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:p-4 sm:h-[80dvh] sm:max-w-3xl">
        <DialogHeader className="pe-8 text-left">
          <DialogTitle className="truncate">
            {fileName ?? "Visualizar arquivo"}
          </DialogTitle>
          <DialogDescription>
            Pinça ou toque duplo para dar zoom.
          </DialogDescription>
        </DialogHeader>

        <FileViewer
          fileUrl={fileUrl}
          fileName={fileName}
          className="min-h-0 flex-1"
        />
      </DialogContent>
    </Dialog>
  );
}
