"use client"

import * as React from "react"
import { FileText, RefreshCw, UploadCloud, X } from "lucide-react"
import { notify } from "@/components/ds/feedback/notification"
import type { Accept } from "react-dropzone"
import {
  Dropzone,
  DropZoneArea,
  DropzoneDescription,
  DropzoneFileList,
  DropzoneFileListItem,
  DropzoneFileMessage,
  DropzoneMessage,
  DropzoneRemoveFile,
  DropzoneRetryFile,
  DropzoneTrigger,
  useDropzone,
} from "@/components/ui/dropzone"
import { Progress } from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

type UploadInputProps = {
  className?: string
  label?: string
  hint?: string
  multiple?: boolean
  accept?: Accept
  maxSize?: number
  maxFiles?: number
  onChange?: (files: File[]) => void
  uploadFile?: (
    file: File,
    context: { setProgress: (progress: number) => void },
  ) => Promise<{ status: "success" } | { status: "error"; error: string }>
  children?: React.ReactNode
  /**
   * When provided, the "whole area becomes a dropzone" takeover is scoped to
   * this container (position: absolute, inset-0) instead of the whole window
   * (position: fixed). Use this when UploadInput is rendered inside a Dialog
   * or other transformed ancestor, where `position: fixed` no longer resolves
   * against the viewport. When omitted, behavior is unchanged (window-wide).
   */
  overlayContainerRef?: React.RefObject<HTMLElement | null>
}

/** "PDF, PNG ou JPG · até 25 MB", a partir do accept e do tamanho máximo. */
function describeAccepted(accept?: Accept, maxSize?: number) {
  const formats = Array.from(
    new Set(
      Object.values(accept ?? {})
        .flat()
        .map((ext) => ext.replace(/^\./, "").toUpperCase())
        .map((ext) => (ext === "JPEG" ? "JPG" : ext)),
    ),
  )
  const formatText =
    formats.length > 1
      ? `${formats.slice(0, -1).join(", ")} ou ${formats.at(-1)}`
      : formats[0]
  const sizeText = maxSize
    ? `até ${Math.round(maxSize / 1_000_000)} MB`
    : undefined
  return [formatText, sizeText].filter(Boolean).join(" · ")
}

function eventHasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files")
}

export function UploadInput({
  className,
  label = "Arraste os arquivos aqui",
  hint = "ou clique para selecionar",
  multiple = false,
  accept,
  maxSize,
  maxFiles,
  onChange,
  uploadFile,
  overlayContainerRef,
}: UploadInputProps) {
  const isScoped = overlayContainerRef !== undefined
  const lastRootErrorRef = React.useRef<string | undefined>(undefined)
  const removeSuccessTimeoutsRef = React.useRef<Map<string, number>>(new Map())
  const windowDragDepthRef = React.useRef(0)
  const [isWindowDragActive, setIsWindowDragActive] = React.useState(false)
  const [overlayTopOffset, setOverlayTopOffset] = React.useState(0)

  const dropzone = useDropzone<File, string>({
    onDropFile: async (file, context) => {
      if (!uploadFile) {
        notify.success("Arquivo pronto", `${file.name} foi adicionado com sucesso.`)
        return { status: "success", result: file }
      }

      const result = await uploadFile(file, context)
      if (result.status === "error") {
        notify.error(`Falha ao enviar ${file.name}`, result.error)
        return { status: "error", error: result.error }
      }

      notify.success("Envio concluído", `${file.name} foi enviado com sucesso.`)
      return { status: "success", result: file }
    },
    onRootError: (error) => {
      if (!error || lastRootErrorRef.current === error) return
      notify.error("Não foi possível adicionar o arquivo.", error)
      lastRootErrorRef.current = error
    },
    validation: {
      accept,
      maxSize,
      maxFiles: multiple ? maxFiles : 1,
    },
  })
  const { fileStatuses, onRemoveFile } = dropzone

  const files = React.useMemo(
    () => fileStatuses.map((status) => status.file),
    [fileStatuses],
  )
  const visibleFileStatuses = React.useMemo(
    () => fileStatuses.filter((status) => status.status !== "success"),
    [fileStatuses],
  )

  // Keep the latest onChange in a ref so callers can pass inline callbacks:
  // depending on `onChange` directly re-fires this effect on every parent
  // render, and a parent that sets non-referentially-equal state from it
  // (e.g. `setState(prev => ({ ...prev, file }))`) loops forever.
  const onChangeRef = React.useRef(onChange)
  React.useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  React.useEffect(() => {
    onChangeRef.current?.(files)
  }, [files])

  React.useEffect(() => {
    const activeSuccessIds = new Set(
      fileStatuses.filter((status) => status.status === "success").map((status) => status.id),
    )

    fileStatuses.forEach((status) => {
      if (status.status !== "success") return
      if (removeSuccessTimeoutsRef.current.has(status.id)) return

      const timeoutId = window.setTimeout(() => {
        removeSuccessTimeoutsRef.current.delete(status.id)
        void onRemoveFile(status.id)
      }, 150)

      removeSuccessTimeoutsRef.current.set(status.id, timeoutId)
    })

    removeSuccessTimeoutsRef.current.forEach((timeoutId, id) => {
      if (activeSuccessIds.has(id)) return
      window.clearTimeout(timeoutId)
      removeSuccessTimeoutsRef.current.delete(id)
    })
  }, [fileStatuses, onRemoveFile])

  React.useEffect(() => {
    const timeoutMap = removeSuccessTimeoutsRef.current
    return () => {
      timeoutMap.forEach((timeoutId) => {
        window.clearTimeout(timeoutId)
      })
      timeoutMap.clear()
    }
  }, [])

  React.useEffect(() => {
    const syncOverlayTopOffset = () => {
      if (isScoped) return

      const header = document.querySelector("header")
      if (!(header instanceof HTMLElement)) {
        setOverlayTopOffset(0)
        return
      }

      setOverlayTopOffset(Math.max(header.getBoundingClientRect().bottom, 0))
    }

    const resetWindowDrag = () => {
      windowDragDepthRef.current = 0
      setIsWindowDragActive(false)
    }

    const handleDragEnter = (event: DragEvent) => {
      if (!eventHasFiles(event)) return
      syncOverlayTopOffset()
      windowDragDepthRef.current += 1
      setIsWindowDragActive(true)
    }

    const handleDragOver = (event: DragEvent) => {
      if (!eventHasFiles(event)) return
      event.preventDefault()
      syncOverlayTopOffset()
      setIsWindowDragActive(true)
    }

    const handleDragLeave = (event: DragEvent) => {
      if (!eventHasFiles(event)) return
      windowDragDepthRef.current = Math.max(windowDragDepthRef.current - 1, 0)
      if (windowDragDepthRef.current === 0) {
        setIsWindowDragActive(false)
      }
    }

    const handleDrop = (event: DragEvent) => {
      if (!eventHasFiles(event)) return
      event.preventDefault()
      resetWindowDrag()
    }

    const scopedTarget = overlayContainerRef?.current

    if (scopedTarget) {
      scopedTarget.addEventListener("dragenter", handleDragEnter)
      scopedTarget.addEventListener("dragover", handleDragOver)
      scopedTarget.addEventListener("dragleave", handleDragLeave)
      scopedTarget.addEventListener("drop", handleDrop)

      return () => {
        scopedTarget.removeEventListener("dragenter", handleDragEnter)
        scopedTarget.removeEventListener("dragover", handleDragOver)
        scopedTarget.removeEventListener("dragleave", handleDragLeave)
        scopedTarget.removeEventListener("drop", handleDrop)
      }
    }

    window.addEventListener("dragenter", handleDragEnter)
    window.addEventListener("dragover", handleDragOver)
    window.addEventListener("dragleave", handleDragLeave)
    window.addEventListener("drop", handleDrop)
    window.addEventListener("resize", syncOverlayTopOffset)
    window.addEventListener("scroll", syncOverlayTopOffset, { passive: true })

    syncOverlayTopOffset()

    return () => {
      window.removeEventListener("dragenter", handleDragEnter)
      window.removeEventListener("dragover", handleDragOver)
      window.removeEventListener("dragleave", handleDragLeave)
      window.removeEventListener("drop", handleDrop)
      window.removeEventListener("resize", syncOverlayTopOffset)
      window.removeEventListener("scroll", syncOverlayTopOffset)
    }
  }, [overlayContainerRef, isScoped])

  const isExpandedDropzone = isWindowDragActive || dropzone.isDragActive
  const acceptedHint = describeAccepted(accept, maxSize)

  return (
    <Dropzone {...dropzone}>
      <div className={cn("space-y-3", className)}>
        {isExpandedDropzone && (
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none z-40 animate-in fade-in-0 duration-200 bg-background/70 backdrop-blur-[2px]",
              isScoped ? "absolute inset-0" : "fixed inset-x-0 bottom-0",
            )}
            style={isScoped ? undefined : { top: `${overlayTopOffset}px` }}
          />
        )}

        {/*
          Com mouse (pointer-fine): área tracejada de arrastar e soltar.
          Em telas de toque (pointer-coarse) não existe arrastar: a área vira
          um botão de largura total para escolher do aparelho ou da nuvem,
          com os formatos aceitos logo abaixo. Decidido pelo tipo de ponteiro
          e não pela largura, para notebook/tablet com mouse manter o arrastar.
        */}
        <DropZoneArea className="flex-col border-dashed px-6 py-8 pointer-coarse:border-0 pointer-coarse:bg-transparent pointer-coarse:p-0">
          <div className="flex w-full flex-col items-center gap-2 text-center pointer-coarse:gap-1.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-xs pointer-coarse:hidden">
              <UploadCloud className="h-5 w-5 text-muted-foreground" />
            </div>
            <div className="text-sm font-medium leading-none pointer-coarse:hidden">
              {label}
            </div>
            <DropzoneDescription className="pointer-coarse:hidden">
              {hint}
            </DropzoneDescription>
            <DropzoneTrigger className="mt-1 inline-flex items-center justify-center gap-2 rounded-md text-sm pointer-coarse:order-first pointer-coarse:mt-0 pointer-coarse:h-11 pointer-coarse:w-full pointer-coarse:bg-primary pointer-coarse:text-primary-foreground pointer-coarse:hover:bg-primary/90">
              <UploadCloud aria-hidden className="hidden size-4 pointer-coarse:block" />
              <span className="pointer-coarse:hidden">Selecionar</span>
              <span className="hidden pointer-coarse:inline">
                {multiple ? "Escolher arquivos" : "Escolher arquivo"}
              </span>
            </DropzoneTrigger>
            {acceptedHint ? (
              <p className="text-xs text-muted-foreground pointer-fine:mt-1">
                {acceptedHint}
              </p>
            ) : null}
            <DropzoneMessage className="empty:hidden" />
          </div>
        </DropZoneArea>

        {isExpandedDropzone && (
          <DropZoneArea
            data-state="open"
            style={isScoped ? undefined : { top: `${overlayTopOffset + 16}px` }}
            className={cn(
              "z-50 flex-col rounded-xl border-2 border-dashed border-primary bg-background/95 px-6 py-8 shadow-2xl backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:slide-in-from-bottom-2",
              isScoped ? "absolute inset-3" : "fixed inset-x-4 bottom-4",
            )}
          >
            <div className="flex flex-col items-center gap-3 text-center">
              <div className="flex h-14 w-14 scale-110 items-center justify-center rounded-full border border-primary/25 bg-primary/8 text-foreground shadow-xs animate-pulse">
                <UploadCloud className="h-6 w-6 text-primary" />
              </div>
              <div className="text-base font-semibold leading-none">
                Solte o arquivo para enviar
              </div>
              <DropzoneDescription className="max-w-sm text-sm">
                {isScoped
                  ? "Solte os arquivos para enviar"
                  : "Solte os arquivos para enviar"}
              </DropzoneDescription>
            </div>
          </DropZoneArea>
        )}

        {visibleFileStatuses.length > 0 && (
          <DropzoneFileList>
            {visibleFileStatuses.map((file) => (
              <DropzoneFileListItem
                key={file.id}
                file={file}
                className="animate-in fade-in slide-in-from-top-1 gap-1 border border-border bg-card py-1.5 pr-1.5 pl-3 duration-200 ease-out-soft motion-reduce:animate-none"
              >
                <div className="flex items-center gap-3">
                  <FileText className="size-4 shrink-0 text-muted-foreground" />
                  <span
                    className="min-w-0 flex-1 truncate text-sm text-foreground"
                    title={file.fileName}
                  >
                    {file.fileName}
                  </span>
                  {file.status === "pending" &&
                    (file.progress >= 100 ? (
                      // Bytes enviados; o servidor ainda está salvando no Drive.
                      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <Spinner className="size-3.5" />
                        Processando…
                      </span>
                    ) : (
                      <span className="flex shrink-0 items-center gap-2">
                        <Progress
                          value={file.progress}
                          className="h-1.5 w-20 sm:w-28"
                          aria-label={`Enviando ${file.fileName}`}
                        />
                        <span className="w-8 text-right text-xs tabular-nums text-muted-foreground">
                          {Math.round(file.progress)}%
                        </span>
                      </span>
                    ))}
                  <div className="flex shrink-0 items-center">
                    {file.status === "error" && (
                      <DropzoneRetryFile variant="ghost" size="icon-sm" aria-label="Tentar novamente">
                        <RefreshCw className="size-4" />
                      </DropzoneRetryFile>
                    )}
                    <DropzoneRemoveFile variant="ghost" size="icon-sm" aria-label="Remover arquivo">
                      <X className="size-4" />
                    </DropzoneRemoveFile>
                  </div>
                </div>
                {/* Só renderiza com erro: vazio, reservava h-5 de espaço em branco */}
                {file.status === "error" && <DropzoneFileMessage className="h-auto" />}
              </DropzoneFileListItem>
            ))}
          </DropzoneFileList>
        )}
      </div>
    </Dropzone>
  )
}
