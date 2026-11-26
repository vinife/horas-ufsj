import { FileImage } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Placeholder de mídia enquanto o arquivo carrega: um bloco neutro com o
 * ícone de arquivo e um brilho atravessando. Não imita o conteúdo (o tipo
 * só é conhecido depois de tentar carregar como imagem ou PDF).
 */
export function FileViewerSkeleton({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-label="Carregando arquivo"
      className={cn("flex h-full min-h-64 w-full p-3", className)}
    >
      <div className="relative flex flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-md bg-muted">
        <FileImage
          aria-hidden
          className="size-10 text-muted-foreground/50"
          strokeWidth={1.5}
        />
        <span className="text-xs text-muted-foreground">Carregando arquivo…</span>

        {/* Brilho: faixa clara diagonal que cruza o bloco em loop. */}
        <span
          aria-hidden
          className="animate-shimmer pointer-events-none absolute inset-0 bg-linear-to-r from-transparent via-foreground/[0.06] to-transparent motion-reduce:hidden"
        />
      </div>
    </div>
  );
}
