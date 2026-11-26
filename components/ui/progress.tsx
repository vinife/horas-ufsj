"use client"

import * as React from "react"
import { Progress as ProgressPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Progress({
  className,
  value,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  // Monta vazia e enche até o valor no frame seguinte, para a barra
  // "carregar" ao aparecer; depois acompanha as mudanças de valor.
  const [shown, setShown] = React.useState(0)
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(value || 0))
    return () => cancelAnimationFrame(frame)
  }, [value])

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={cn(
        "relative flex h-3 w-full items-center overflow-x-hidden rounded-full bg-muted",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="size-full flex-1 bg-primary transition-transform duration-700 ease-out-soft motion-reduce:transition-none"
        style={{ transform: `translateX(-${100 - shown}%)` }}
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
