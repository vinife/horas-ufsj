"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

/**
 * Tema claro/escuro via classe `dark` no <html>. Sem escolha do usuário segue o
 * sistema; o script do next-themes aplica a classe antes da pintura (sem flash).
 */
export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider {...props}>{children}</NextThemesProvider>;
}
