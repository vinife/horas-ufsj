import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Notifications } from "@/components/ds/feedback/notification";
import { DemoModeBanner } from "@/components/layout/demo-mode-banner";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { QueryProvider } from "@/components/providers/query-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { Suspense } from "react";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Usada só via `font-mono`, que hoje não aparece na UI: sem preload para não
// baixar a fonte antecipadamente sem necessidade.
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

export const metadata: Metadata = {
  title: "Horas UFSJ",
  description:
    "Gestão de horas complementares, extensão e estágio dos alunos da UFSJ.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // As variáveis de fonte ficam no <html> porque o Tailwind v4 aplica o
    // font-family (var(--font-sans)) no próprio <html>.
    <html
      lang="pt-BR"
      className={`${geistSans.variable} ${geistMono.variable}`}
      // O next-themes adiciona a classe `dark` antes da hidratação.
      suppressHydrationWarning
    >
      <body className="antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <NuqsAdapter>
            <QueryProvider>
              <Suspense fallback={null}>
                <DemoModeBanner />
              </Suspense>
              {children}
              <Notifications />
            </QueryProvider>
          </NuqsAdapter>
        </ThemeProvider>
      </body>
    </html>
  );
}
