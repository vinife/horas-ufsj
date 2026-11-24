"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ds/button";
import { cn } from "@/lib/utils";

/** Ícones sol/lua sobrepostos; a classe `dark` do <html> decide qual aparece. */
export function ThemeIcon({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex size-4", className)} aria-hidden>
      <SunIcon className="absolute size-full scale-100 rotate-0 transition-transform dark:scale-0 dark:-rotate-90" />
      <MoonIcon className="absolute size-full scale-0 rotate-90 transition-transform dark:scale-100 dark:rotate-0" />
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
      className={cn("size-9 min-w-0 shrink-0 rounded-full p-0", className)}
      onClick={toggleTheme}
      aria-label="Alternar tema claro/escuro"
      title="Alternar tema claro/escuro"
    >
      <ThemeIcon className="size-[18px]" />
    </Button>
  );
}
