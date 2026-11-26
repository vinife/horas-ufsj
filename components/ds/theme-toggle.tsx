"use client";

import * as React from "react";
import { MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ds/button";
import { cn } from "@/lib/utils";

/**
 * Ícone de sol (claro) ou lua (escuro), que gira ao trocar de tema.
 *
 * Usa `animation` e não `transition`: o `disableTransitionOnChange` do
 * next-themes desliga todas as transições durante a troca de tema, o que
 * anulava a rotação. Até montar (sem tema resolvido no SSR) os dois ícones
 * ficam sobrepostos e a classe `dark` decide qual aparece, sem flash.
 */
export function ThemeIcon({ className }: { className?: string }) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);

  if (!mounted || !resolvedTheme) {
    return (
      <span className={cn("relative inline-flex size-4", className)} aria-hidden>
        <SunIcon className="absolute size-full dark:hidden" />
        <MoonIcon className="absolute hidden size-full dark:block" />
      </span>
    );
  }

  const Icon = resolvedTheme === "dark" ? MoonIcon : SunIcon;
  return (
    <span className={cn("relative inline-flex size-4", className)} aria-hidden>
      <Icon
        key={resolvedTheme}
        className="animate-in fade-in spin-in-90 zoom-in-50 absolute size-full duration-300 ease-out-soft motion-reduce:animate-none"
      />
    </span>
  );
}

export function useToggleTheme() {
  const { resolvedTheme, setTheme } = useTheme();
  // O primeiro clique sai do "system" e grava a escolha do usuário.
  return () => setTheme(resolvedTheme === "dark" ? "light" : "dark");
}

export function ThemeToggle({ className }: { className?: string }) {
  const toggleTheme = useToggleTheme();

  return (
    <Button
      intent="secondary"
      size="icon"
      className={cn(
        // Sem fundo, como o botão de menu (⋯); fundo leve só no hover.
        "size-9 min-w-0 shrink-0 rounded-full bg-transparent p-0 text-muted-foreground hover:bg-muted hover:text-foreground",
        className,
      )}
      onClick={toggleTheme}
      aria-label="Alternar tema"
      title="Alternar tema"
    >
      <ThemeIcon className="size-[18px]" />
    </Button>
  );
}
