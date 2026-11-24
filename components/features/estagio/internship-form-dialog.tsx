"use client";

import * as React from "react";
import { Save } from "lucide-react";
import { Button } from "@/components/ds/button";
import { notify } from "@/components/ds/notification";
import { UploadInput } from "@/components/ds/uploadinput";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import {
  uploadAccept,
  MAX_UPLOAD_SIZE_BYTES,
} from "@/lib/schemas/upload.schema";

const INTERNSHIP_ENDPOINT = "/api/student/internship";

type InternshipFormDialogMode = "create" | "edit" | "extend";

type InternshipFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: InternshipFormDialogMode;
  onSuccess?: () => void;
};

function getDialogCopy(mode: InternshipFormDialogMode) {
  switch (mode) {
    case "edit":
      return {
        title: "Corrigir e reenviar termo",
        description:
          "Envie a versão corrigida do termo. As versões anteriores ficam salvas no histórico.",
      };
    case "extend":
      return {
        title: "Solicitar aditivo de estágio",
        description:
          "Envie o termo aditivo. A coordenação preencherá o novo período e devolverá o termo assinado.",
      };
    default:
      return {
        title: "Enviar termo de compromisso",
        description:
          "Envie o termo de compromisso do estágio. A coordenação preencherá os dados, assinará e devolverá o termo para iniciar o estágio.",
      };
  }
}

export function InternshipFormDialog({
  open,
  onOpenChange,
  mode,
  onSuccess,
}: InternshipFormDialogProps) {
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [uploadKey, setUploadKey] = React.useState(0);
  const dialogBodyRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    setSelectedFile(null);
    setUploadKey((prev) => prev + 1);
  }, [open]);

  const copy = getDialogCopy(mode);

  const handleSubmit = async () => {
    if (!selectedFile) {
      notify.warning(
        "Arquivo obrigatório",
        "Selecione o termo antes de enviar.",
      );
      return;
    }

    const formData = new FormData();
    formData.append("file", selectedFile);

    setIsSubmitting(true);
    try {
      const res = await fetch(INTERNSHIP_ENDPOINT, {
        method: mode === "create" ? "POST" : "PATCH",
        credentials: "include",
        body: formData,
      });

      const data = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(
          data?.error ?? "Não foi possível enviar o termo.",
        );
      }

      notify.success(
        "Termo enviado",
        "O termo foi enviado para assinatura da coordenação.",
      );
      onSuccess?.();
      onOpenChange(false);
    } catch (error) {
      notify.error(
        "Falha ao enviar termo",
        error instanceof Error
          ? error.message
          : "Não foi possível enviar o termo.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <div ref={dialogBodyRef} className="relative grid gap-4">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <div className="grid gap-2">
              <label className="text-sm font-medium">Termo</label>
              <UploadInput
                key={uploadKey}
                multiple={false}
                accept={uploadAccept}
                maxSize={MAX_UPLOAD_SIZE_BYTES}
                overlayContainerRef={dialogBodyRef}
                onChange={(files) => {
                  if (files.length > 0) {
                    setSelectedFile(files[0]);
                  }
                }}
              />
              {selectedFile ? (
                <p className="text-xs text-muted-foreground">
                  Arquivo selecionado: {selectedFile.name}
                </p>
              ) : null}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              intent="secondary"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              intent="primary"
              onClick={handleSubmit}
              disabled={isSubmitting}
              className="gap-2"
            >
              {isSubmitting ? (
                <>
                  <Spinner className="h-4 w-4" />
                  Enviando...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  Enviar
                </>
              )}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
