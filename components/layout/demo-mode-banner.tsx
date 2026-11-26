import { connection } from "next/server";
import { isDemoLoginEnabled } from "@/lib/server/demo-login";

/** Faixa fixa no topo enquanto DEMO_LOGIN=true, para o modo não passar despercebido. */
export async function DemoModeBanner() {
  // Lê DEMO_LOGIN em tempo de execução (não no build da imagem).
  await connection();
  if (!isDemoLoginEnabled()) return null;

  return (
    <div
      role="status"
      className="bg-status-pending px-4 py-1.5 text-center text-xs font-medium text-status-pending-foreground"
    >
      Modo demonstração: dados de teste, não use informações reais.
    </div>
  );
}
