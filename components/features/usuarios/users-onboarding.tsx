import { Ban, KeyRound, UserCheck, UserPlus } from "lucide-react";
import type { OnboardingContent } from "@/components/shared/onboarding/types";

export const ADMIN_USUARIOS_ONBOARDING: OnboardingContent = {
  key: "admin.usuarios",
  title: "Usuários",
  summary: "Como liberar o acesso e definir o que cada administrador pode fazer.",
  phases: [
    {
      steps: [
        {
          icon: UserPlus,
          title: "Pedido de acesso",
          description:
            "Quem entra pela primeira vez fica aguardando aprovação e aparece no topo da lista.",
        },
        {
          icon: UserCheck,
          title: "Aprove ou recuse",
          description:
            "Use os botões da linha. A pessoa só entra no sistema depois de aprovada.",
        },
        {
          icon: KeyRound,
          title: "Defina as permissões",
          description:
            "Para administradores, escolha as áreas que cada um pode avaliar: atividades complementares, extensão, estágio e usuários.",
        },
        {
          icon: Ban,
          title: "Bloqueie quando necessário",
          description:
            "Uma conta bloqueada perde o acesso imediatamente. Dá para desbloquear depois.",
        },
      ],
    },
  ],
};
