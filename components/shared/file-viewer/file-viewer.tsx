"use client";

import * as React from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import {
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ds/button";
import { FileViewerErrorBoundary } from "@/components/shared/file-viewer/file-viewer-error-boundary";
import { FileViewerSkeleton } from "./file-viewer-skeleton";
import { MAX_SCALE, MIN_SCALE, useZoomPan } from "./use-zoom-pan";
import { cn } from "@/lib/utils";

const FileViewerPdf = dynamic(() => import("./file-viewer-pdf"), {
  ssr: false,
  loading: () => <FileViewerSkeleton />,
});

type FileViewerProps = {
  fileUrl: string;
  fileName?: string;
  className?: string;
  /** Mostra o botão "Expandir" (ex.: abrir em tela cheia no mobile). */
  onExpand?: () => void;
};

type PreviewMode = "image" | "pdf" | "error";

function FileViewerContent({
  fileUrl,
  fileName,
  className,
  onExpand,
}: FileViewerProps) {
  const trimmedUrl = fileUrl?.trim() ?? "";

  const [mode, setMode] = React.useState<PreviewMode>("image");
  const [numPages, setNumPages] = React.useState(0);
  const [currentPage, setCurrentPage] = React.useState(1);
  const [containerSize, setContainerSize] = React.useState({
    width: 0,
    height: 0,
  });
  const [imageLoaded, setImageLoaded] = React.useState(false);

  const frameRef = React.useRef<HTMLDivElement>(null);
  const zoom = useZoomPan(frameRef);
  const { reset: resetZoom } = zoom;

  React.useEffect(() => {
    setMode("image");
    setImageLoaded(false);
    setNumPages(0);
    setCurrentPage(1);
    resetZoom();
  }, [fileUrl, resetZoom]);

  React.useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setContainerSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });

    resizeObserver.observe(frame);
    return () => resizeObserver.disconnect();
  }, []);

  const goToPage = (page: number) => {
    setCurrentPage(page);
    resetZoom();
  };

  const canRenderImage = trimmedUrl.length > 0 && mode === "image";
  const canRenderPdf = trimmedUrl.length > 0 && mode === "pdf";
  const showEmptyState = mode === "error" || trimmedUrl.length === 0;
  const showPageNav = mode === "pdf" && numPages > 1;

  return (
    <div
      className={cn("flex h-full w-full min-h-0 flex-col gap-2", className)}
    >
      <div
        ref={frameRef}
        className="relative flex min-h-0 flex-1 select-none items-center justify-center overflow-hidden rounded-lg border bg-muted/20"
        {...(showEmptyState ? {} : zoom.frameProps)}
      >
        {showEmptyState ? (
          <div className="flex w-full flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
            <ImageOff className="h-10 w-10" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                Não foi possível carregar o arquivo
              </p>
              <p className="text-xs">
                O arquivo pode ter sido removido. Feche e tente abrir de novo.
              </p>
            </div>
          </div>
        ) : canRenderImage ? (
          <>
            {/* Skeleton até a imagem carregar; se não for imagem, o modo
                vira "pdf" e o PDF mostra o mesmo skeleton enquanto carrega. */}
            {!imageLoaded ? (
              <FileViewerSkeleton className="absolute inset-0" />
            ) : null}
            <div className="relative h-full w-full" style={zoom.contentStyle}>
              <Image
                src={trimmedUrl}
                alt={fileName ? `Arquivo ${fileName}` : "Arquivo"}
                fill
                draggable={false}
                className={cn(
                  "object-contain transition-opacity duration-300 ease-out-soft motion-reduce:transition-none",
                  imageLoaded ? "opacity-100" : "opacity-0",
                )}
                onLoad={() => setImageLoaded(true)}
                onError={() => setMode("pdf")}
                unoptimized
              />
            </div>
          </>
        ) : canRenderPdf ? (
          <div style={zoom.contentStyle}>
            <FileViewerPdf
              fileUrl={trimmedUrl}
              currentPage={currentPage}
              containerWidth={containerSize.width}
              containerHeight={containerSize.height}
              onLoadSuccess={(total) => {
                setNumPages(total);
                setCurrentPage(1);
              }}
              onLoadError={() => setMode("error")}
            />
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            intent="secondary"
            size="icon-sm"
            onClick={zoom.zoomOut}
            disabled={zoom.scale <= MIN_SCALE}
            aria-label="Diminuir zoom"
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <button
            type="button"
            onClick={zoom.reset}
            disabled={!zoom.isZoomed}
            className="min-w-12 rounded-md px-1 py-1 text-center text-xs tabular-nums text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"
            aria-label="Restaurar zoom (100%)"
            title="Restaurar zoom"
          >
            {Math.round(zoom.scale * 100)}%
          </button>
          <Button
            type="button"
            intent="secondary"
            size="icon-sm"
            onClick={zoom.zoomIn}
            disabled={zoom.scale >= MAX_SCALE}
            aria-label="Aumentar zoom"
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-1">
          {showPageNav ? (
            <>
              <Button
                type="button"
                intent="secondary"
                size="icon-sm"
                onClick={() => goToPage(Math.max(1, currentPage - 1))}
                disabled={currentPage <= 1}
                aria-label="Página anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-14 text-center text-xs tabular-nums text-muted-foreground">
                {currentPage} / {numPages}
              </span>
              <Button
                type="button"
                intent="secondary"
                size="icon-sm"
                onClick={() => goToPage(Math.min(numPages, currentPage + 1))}
                disabled={currentPage >= numPages}
                aria-label="Próxima página"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </>
          ) : null}

          {onExpand && !showEmptyState ? (
            <Button
              type="button"
              intent="secondary"
              size="icon-sm"
              onClick={onExpand}
              aria-label="Expandir arquivo"
              title="Expandir"
              className={showPageNav ? "ms-1" : undefined}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function FileViewer(props: FileViewerProps) {
  return (
    <FileViewerErrorBoundary className={props.className}>
      <FileViewerContent {...props} />
    </FileViewerErrorBoundary>
  );
}
