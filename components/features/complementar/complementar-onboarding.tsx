import {
  ClipboardCheck,
  Eye,
  Gauge,
  GraduationCap,
  Inbox,
  Mail,
  ScanSearch,
  Sparkles,
  Upload,
} from "lucide-react";
import type { OnboardingContent } from "@/components/shared/onboarding/types";
import type { HourLimits } from "@/lib/types/hour-limits";

export function studentComplementarOnboarding({ complementar: TOTAL }: HourLimits): OnboardingContent {
  return {
    key: "student.complementar",
    title: "Atividades complementares",
    summary: `Você precisa de ${TOTAL} h de atividades complementares ao longo do curso.`,
    source: "IN 01/2024 CCOMP",
    phases: [
      {
        steps: [
          {
            icon: Sparkles,
            title: "Faça as atividades",
            description:
              "Cursos, eventos, monitoria, iniciação científica e outras do Anexo I. Só valem atividades feitas depois do seu ingresso no curso.",
          },
          {
            icon: Upload,
            title: "Envie cada certificado",
            description:
              "Um arquivo por atividade, em PDF, JPG ou PNG, assinado digitalmente.",
            timing: "quando concluir a atividade",
          },
          {
            icon: ScanSearch,
            title: "Pré-análise automática",
            description:
              "O sistema lê o certificado e sugere o tipo de atividade e as horas para a coordenação.",
          },
          {
            icon: ClipboardCheck,
            title: "A coordenação avalia",
            description:
              "O certificado é aprovado com o tipo e as horas do Anexo I (cada tipo tem um limite) ou recusado com o motivo. Se for recusado, corrija e envie de novo.",
          },
          {
            icon: Gauge,
            title: "Acompanhe suas horas",
            description: `O total aprovado e as horas por tipo aparecem em "Horas aprovadas", até completar ${TOTAL} h.`,
          },
          {
            icon: GraduationCap,
            title: "Registro no sistema acadêmico",
            description: `Com as ${TOTAL} h completas, a coordenação confere e registra as horas no seu histórico.`,
            timing: `ao completar ${TOTAL} h`,
          },
        ],
      },
    ],
  };
}

export function adminComplementarOnboarding({ complementar: TOTAL }: HourLimits): OnboardingContent {
  return {
    key: "admin.complementar",
    title: "Atividades complementares",
    summary: "Como avaliar os certificados enviados pelos alunos.",
    source: "IN 01/2024 CCOMP",
    phases: [
      {
        steps: [
          {
            icon: Inbox,
            title: "Certificados pendentes",
            description:
              'O filtro "Pendentes" lista os alunos com certificados aguardando avaliação, com o prazo de cada um.',
          },
          {
            icon: Eye,
            title: "Confira o certificado",
            description:
              "Abra o aluno, visualize cada arquivo e veja a sugestão de tipo e horas feita pela IA.",
          },
          {
            icon: ClipboardCheck,
            title: "Aprove ou recuse",
            description:
              "Ao aprovar, escolha o tipo do Anexo I e as horas (o limite do tipo é aplicado no total do aluno). Ao recusar, explique o motivo.",
          },
          {
            icon: Mail,
            title: "O aluno é avisado",
            description: "A decisão chega ao aluno por e-mail e no sistema.",
          },
          {
            icon: GraduationCap,
            title: "Registro acadêmico",
            description: `Quando o aluno completa ${TOTAL} h, os responsáveis recebem um aviso para fazer o registro.`,
            timing: `ao completar ${TOTAL} h`,
          },
        ],
      },
    ],
  };
}
