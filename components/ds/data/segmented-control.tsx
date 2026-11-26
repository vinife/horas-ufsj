"use client";

import * as React from "react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

type SegmentedOption<T extends string> = { value: T; label: React.ReactNode };

type SegmentedControlProps<T extends string> = {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  "aria-label": string;
  className?: string;
};

type ThumbRect = { left: number; width: number };

/**
 * Filtro de escolha única com visual de abas (mesma altura e raio das
 * abas/inputs). Semanticamente é um radiogroup.
 *
 * O fundo do item marcado é um "polegar" único que desliza até o novo item.
 * Até a primeira medição o fundo fica no próprio item marcado, sem flash.
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  className,
  ...props
}: SegmentedControlProps<T>) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = React.useState<ThumbRect | null>(null);
  // Só anima depois do primeiro posicionamento (senão o polegar "voa" do 0).
  const [animate, setAnimate] = React.useState(false);

  const measure = React.useCallback(() => {
    const root = rootRef.current;
    const checked = root?.querySelector<HTMLElement>('[data-state="checked"]');
    if (!root || !checked) return;
    setThumb((prev) =>
      prev &&
      prev.left === checked.offsetLeft &&
      prev.width === checked.offsetWidth
        ? prev
        : { left: checked.offsetLeft, width: checked.offsetWidth },
    );
  }, []);

  React.useLayoutEffect(() => {
    measure();
  }, [measure, value]);

  React.useEffect(() => {
    if (!thumb || animate) return;
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, [thumb, animate]);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(root);
    return () => observer.disconnect();
  }, [measure]);

  const measured = thumb !== null;

  return (
    <RadioGroupPrimitive.Root
      ref={rootRef}
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      orientation="horizontal"
      aria-label={props["aria-label"]}
      className={cn(
        "relative inline-flex h-9 w-full items-center gap-0.5 rounded-group bg-muted p-1 sm:w-auto",
        className,
      )}
    >
      {measured ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-1 bottom-1 left-0 rounded-md bg-background shadow-sm dark:bg-input/30",
            animate &&
              "transition-[transform,width] duration-250 ease-out-soft motion-reduce:transition-none",
          )}
          style={{
            width: thumb.width,
            transform: `translateX(${thumb.left}px)`,
          }}
        />
      ) : null}

      {options.map((option) => (
        <RadioGroupPrimitive.Item
          key={option.value}
          value={option.value}
          className={cn(
            "relative inline-flex h-full flex-1 items-center justify-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none sm:flex-none",
            "hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
            "data-[state=checked]:text-foreground",
            // Fundo no próprio item só até o polegar existir.
            !measured &&
              "data-[state=checked]:bg-background data-[state=checked]:shadow-sm dark:data-[state=checked]:bg-input/30",
          )}
        >
          {option.label}
        </RadioGroupPrimitive.Item>
      ))}
    </RadioGroupPrimitive.Root>
  );
}
