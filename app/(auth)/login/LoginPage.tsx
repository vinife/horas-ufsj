"use client";

import * as React from "react";
import { notify } from "@/components/ds/feedback/notification";
import { unstable_rethrow, useSearchParams } from "next/navigation";
import { Card } from "@/components/ds/card";
import { Button } from "@/components/ds/button";
import { CcompLogo, UfsjLogo } from "@/components/ds/logos";
import { demoSignInAction } from "@/app/actions/auth";

function GoogleIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5 rounded-full bg-white p-0.5"
    >
      <path
        d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5a4.8 4.8 0 0 1-2 3.1v2.6h3.3c1.9-1.7 3-4.3 3-7.5Z"
        fill="#4285F4"
      />
      <path
        d="M12 22c2.7 0 5-.9 6.7-2.4l-3.3-2.6c-.9.6-2.1 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3v2.7A10 10 0 0 0 12 22Z"
        fill="#34A853"
      />
      <path
        d="M6.4 13.9A6 6 0 0 1 6 12c0-.7.1-1.3.4-1.9V7.4H3A10 10 0 0 0 2 12c0 1.7.4 3.3 1 4.6l3.4-2.7Z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.9c1.5 0 2.8.5 3.9 1.5l2.9-2.9A10 10 0 0 0 3 7.4l3.4 2.7C7.2 7.7 9.4 5.9 12 5.9Z"
        fill="#EA4335"
      />
    </svg>
  );
}

type DemoKind = "student" | "admin";

export default function LoginPage({ demoLogin = false }: { demoLogin?: boolean }) {
  const searchParams = useSearchParams();
  const errorCode = searchParams.get("error");
  const shownErrorRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!errorCode || shownErrorRef.current === errorCode) return;

    if (errorCode === "pending-approval") {
      notify.warning(
        "Acesso aguardando aprovação",
        "Um responsável precisa liberar sua conta antes do primeiro acesso.",
      );
    } else if (errorCode === "access-rejected") {
      notify.error(
        "Acesso recusado",
        "Fale com um responsável pelo sistema para pedir a liberação.",
      );
    } else if (
      errorCode === "unauthorized" ||
      errorCode === "unauthorized-domain"
    ) {
      notify.error(
        "Conta sem acesso",
        "Peça a liberação a um responsável pelo sistema.",
      );
    } else if (errorCode === "oauth-session-expired") {
      notify.error(
        "Não foi possível concluir o login Google",
        "Inicie o login novamente. Confira se está acessando pelo endereço configurado em AUTH_URL.",
      );
    }

    shownErrorRef.current = errorCode;
  }, [errorCode]);

  function loginWithGoogle() {
    window.location.href = "/api/auth/signin/google";
  }

  function loginWithInstitutional() {
    window.location.href = "/api/auth/signin/institucional";
  }

  const [demoPending, setDemoPending] = React.useState<DemoKind | null>(null);
  const [, startTransition] = React.useTransition();

  function loginAsDemo(kind: DemoKind) {
    setDemoPending(kind);
    startTransition(async () => {
      try {
        await demoSignInAction(kind);
      } catch (error) {
        // O redirect do Next pode chegar como exceção: repassa e só trata o resto.
        unstable_rethrow(error);
        notify.error("Não foi possível entrar", "Tente novamente em instantes.");
        setDemoPending(null);
      }
    });
  }

  return (
    <div className="min-h-dvh bg-background sm:flex sm:items-center sm:justify-center sm:p-6">
      <Card className="flex min-h-dvh w-full flex-col justify-center rounded-none border-0 shadow-none sm:min-h-0 sm:max-w-md sm:rounded-2xl sm:border sm:shadow-sm">
        <Card.Header className="flex flex-col items-center gap-6 text-center">
          <div className="flex items-center justify-center gap-8">
            <CcompLogo className="size-22" />
            <UfsjLogo className="size-22" />
          </div>
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold tracking-tight">
              Entrega de certificados de horas
            </h1>
            <p className="text-sm text-muted-foreground">
              Entre com sua conta para enviar e acompanhar seus certificados.
            </p>
          </div>
        </Card.Header>

        <Card.Content className="flex flex-col gap-3">
          <Button
            intent="primary"
            size="lg" className="w-full gap-2"
            onClick={loginWithGoogle}
          >
            <GoogleIcon />
            Entrar com Google
          </Button>

          <Button
            intent="secondary"
            size="lg" className="w-full gap-2"
            onClick={loginWithInstitutional}
          >
            {/* Decorativo; segue a cor do texto do botão. */}
            <UfsjLogo title="" tone="current" className="size-5" />
            Entrar com a conta UFSJ
          </Button>

          {demoLogin && (
            <section
              aria-labelledby="demo-login-title"
              className="mt-3 flex flex-col gap-3 border-t pt-5"
            >
              <div className="flex flex-col gap-1 text-center">
                <h2 id="demo-login-title" className="text-sm font-semibold">
                  Acesso de demonstração
                </h2>
                <p className="text-xs text-muted-foreground">
                  Contas de teste compartilhadas. Não use dados reais.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button
                  intent="tertiary"
                  size="lg"
                  className="w-full"
                  disabled={demoPending !== null}
                  onClick={() => loginAsDemo("student")}
                >
                  {demoPending === "student" ? "Entrando…" : "Entrar como aluno"}
                </Button>
                <Button
                  intent="tertiary"
                  size="lg"
                  className="w-full"
                  disabled={demoPending !== null}
                  onClick={() => loginAsDemo("admin")}
                >
                  {demoPending === "admin" ? "Entrando…" : "Entrar como administrador"}
                </Button>
              </div>
            </section>
          )}
        </Card.Content>
      </Card>
    </div>
  );
}
