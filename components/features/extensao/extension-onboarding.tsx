import {
  CheckCircle2,
  ClipboardCheck,
  FileBadge,
  FilePlus,
  Gauge,
  HandHeart,
  Inbox,
  ShieldCheck,
} from "lucide-react";
import type { OnboardingContent } from "@/components/shared/onboarding/types";
import type { HourLimits } from "@/lib/types/hour-limits";

export function studentExtensaoOnboarding({ extensao: TOTAL }: HourLimits): OnboardingContent {
  return {
    key: "student.extensao",
    title: "Extensão",
    summary: `A Formação em Extensão exige ${TOTAL} h em projetos, programas ou ações de extensão.`,
    source: "IN 03/2024 CCOMP",
    phases: [
      {
        steps: [
          {
            icon: FilePlus,
            title: "Cadastre o projeto",
            description:
              "Informe o título, o coordenador (nome, e-mail e instituição) e o plano de trabalho com as atividades que você vai realizar.",
            timing: "antes de começar as atividades",
          },
          {
            icon: ClipboardCheck,
            title: "A coordenação avalia",
            description:
              "Aprovado, o projeto fica ativo e as atividades do plano estão autorizadas. Se for recusado, corrija e reenvie.",
          },
          {
            icon: HandHeart,
            title: "Realize as atividades",
            description: "Siga o plano de trabalho aprovado.",
          },
          {
            icon: FileBadge,
            title: "Envie o certificado",
            description:
              "Certificado ou declaração assinado eletronicamente pelo coordenador, com seu nome completo, o total de horas e o relatório das atividades.",
            timing: "ao terminar o projeto",
          },
          {
            icon: CheckCircle2,
            title: "Horas aprovadas",
            description:
              "Contam as horas informadas no certificado. Só são aceitas assinaturas eletrônicas com autenticidade verificável.",
          },
          {
            icon: Gauge,
            title: "Some projetos até o total",
            description: `Repita o processo com outros projetos até completar ${TOTAL} h.`,
          },
        ],
      },
    ],
  };
}

export const ADMIN_EXTENSAO_ONBOARDING: OnboardingContent = {
  key: "admin.extensao",
  title: "Projetos de extensão",
  summary: "Como avaliar projetos e certificados de extensão.",
  source: "IN 03/2024 CCOMP",
  phases: [
    {
      steps: [
        {
          icon: Inbox,
          title: "Projeto cadastrado",
          description:
            "O aluno informa título, coordenador e plano de trabalho antes de começar.",
        },
        {
          icon: ClipboardCheck,
          title: "Aprove ou recuse o projeto",
          description:
            "A aprovação autoriza o plano de trabalho. Ao recusar, explique o motivo para o aluno corrigir.",
        },
        {
          icon: FileBadge,
          title: "O aluno envia o certificado",
          description: "Depois das atividades, chega o certificado ou declaração do coordenador.",
        },
        {
          icon: ShieldCheck,
          title: "Confira e aprove as horas",
          description:
            "Verifique a assinatura eletrônica, o nome, as horas e o relatório. As horas aprovadas são as do certificado.",
        },
      ],
    },
  ],
};
