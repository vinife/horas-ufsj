"use client";

import * as React from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { FileViewerSkeleton } from "./file-viewer-skeleton";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

type FileViewerPdfProps = {
  fileUrl: string;
  currentPage: number;
  containerWidth: number;
  containerHeight: number;
  onLoadSuccess: (numPages: number) => void;
  onLoadError: () => void;
};

/**
 * Largura que faz a página caber inteira no frame (contain): limitada pela
 * largura e pela altura disponíveis. Sem isso, num frame baixo (mobile) o topo
 * e o rodapé ficavam cortados em 100%.
 */
function fitWidth(width: number, height: number, aspect: number | null) {
  if (width <= 0) return undefined;
  if (!aspect || height <= 0) return width;
  return Math.max(1, Math.floor(Math.min(width, height * aspect)));
}

export default function FileViewerPdf({
  fileUrl,
  currentPage,
  containerWidth,
  containerHeight,
  onLoadSuccess,
  onLoadError,
}: FileViewerPdfProps) {
  // Proporção largura/altura da página atual (varia entre páginas).
  const [aspect, setAspect] = React.useState<number | null>(null);

  return (
    <Document
      file={fileUrl}
      onLoadSuccess={({ numPages }) => onLoadSuccess(numPages)}
      onLoadError={onLoadError}
      loading={<FileViewerSkeleton />}
    >
      <Page
        loading={<FileViewerSkeleton />}
        // A página entra em fade quando termina de renderizar.
        className="animate-in fade-in duration-300 ease-out-soft motion-reduce:animate-none"
        pageNumber={currentPage}
        width={fitWidth(containerWidth, containerHeight, aspect)}
        onLoadSuccess={(page) => {
          const next = page.originalWidth / page.originalHeight;
          setAspect((prev) =>
            prev !== null && Math.abs(prev - next) < 0.001 ? prev : next,
          );
        }}
        renderAnnotationLayer={false}
        renderTextLayer={false}
      />
    </Document>
  );
}
