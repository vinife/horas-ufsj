import {
  Award,
  CalendarClock,
  CalendarPlus,
  FileCheck,
  FileSignature,
  FileX,
  Flag,
  Inbox,
  Stamp,
} from "lucide-react";
import type { OnboardingContent } from "@/components/shared/onboarding/types";
import type { HourLimits } from "@/lib/types/hour-limits";
import {
  EXTENSION_WINDOW_CLOSES_DAYS,
  EXTENSION_WINDOW_OPENS_DAYS,
  PARTIAL_REPORT_CYCLE_MONTHS,
} from "@/lib/internship/rules";

const WINDOW_OPENS_WEEKS = EXTENSION_WINDOW_OPENS_DAYS / 7;
const WINDOW_CLOSES_WEEKS = EXTENSION_WINDOW_CLOSES_DAYS / 7;

const PARTIAL_REPORT_TIMING = `a cada ${PARTIAL_REPORT_CYCLE_MONTHS} meses`;
const EXTENSION_TIMING = `${WINDOW_OPENS_WEEKS} a ${WINDOW_CLOSES_WEEKS} semanas antes do término`;

export function studentEstagioOnboarding({ estagio: HOURS_CAP }: HourLimits): OnboardingContent {
  return {
    key: "student.estagio",
    title: "Estágio",
    summary:
      "A ordem dos documentos do estágio não obrigatório, do termo de compromisso ao certificado.",
    source: "IN 04/2025 CCOMP",
    phases: [
      {
        label: "Antes de começar",
        steps: [
          {
            icon: FileSignature,
            title: "Envie o termo de compromisso",
            description:
              "Junto com o plano de atividades, assinados por você e pela empresa.",
            timing: "pelo menos 1 semana antes do início",
          },
          {
            icon: Stamp,
            title: "A coordenação assina",
            description:
              "A coordenação pode pedir ajustes (e aí você corrige e reenvia). Depois preenche os dados e assina por último. O estágio pode começar na data do termo.",
          },
        ],
      },
      {
        label: "Durante o estágio",
        steps: [
          {
            icon: CalendarClock,
            title: "Relatório parcial",
            description: "Assinado por você e pela empresa.",
            timing: PARTIAL_REPORT_TIMING,
          },
          {
            icon: CalendarPlus,
            title: "Renovação com termo aditivo",
            description:
              "Para prorrogar, envie o termo aditivo com a nova data de término, assinado por você e pela empresa. Sem aditivo aprovado, o estágio termina na data prevista. Aditivos de bolsa ou horário podem ser enviados a qualquer momento.",
            timing: EXTENSION_TIMING,
          },
        ],
      },
      {
        label: "No fim",
        steps: [
          {
            icon: FileCheck,
            title: "Termo de realização e relatório final",
            description:
              "O termo de realização do estágio é assinado pela empresa; o relatório final, por você.",
            timing: "após o término",
          },
          {
            icon: FileX,
            tone: "branch",
            title: "Se o estágio terminar antes",
            description:
              "Além dos dois documentos acima, envie o termo de rescisão, assinado por você e pela empresa.",
            timing: "no encerramento antecipado",
          },
          {
            icon: Award,
            title: "Certificado de estágio",
            description: `Com os relatórios aprovados, a coordenação emite o certificado do período e concede as horas complementares do estágio (${HOURS_CAP === null ? "todas contam" : `até ${HOURS_CAP} h`}).`,
          },
        ],
      },
    ],
    notes: (
      <>
        <span className="font-medium text-foreground">Requisitos:</span> até 20 h
        semanais a partir do 3º período completo e até 30 h a partir do 5º; IECHP
        mínimo de 0,6. O estágio dura até 1 ano, prorrogável por mais 1.
      </>
    ),
  };
}

export function adminEstagioOnboarding({ estagio: HOURS_CAP }: HourLimits): OnboardingContent {
  return {
    key: "admin.estagio",
    title: "Estágios",
    summary: "Como acompanhar um estágio do termo inicial ao certificado.",
    source: "IN 04/2025 CCOMP",
    phases: [
      {
        label: "Início",
        steps: [
          {
            icon: Inbox,
            title: "Termo de compromisso recebido",
            description:
              "O aluno envia o termo e o plano de atividades pelo menos 1 semana antes do início.",
          },
          {
            icon: Stamp,
            title: "Preencha, assine e aprove",
            description:
              "Informe empresa, supervisor e período, anexe o termo assinado pela coordenação e aprove. O estágio fica ativo. Para pedir ajustes, recuse com o motivo.",
          },
        ],
      },
      {
        label: "Acompanhamento",
        steps: [
          {
            icon: CalendarClock,
            title: "Relatórios parciais",
            description: "Avalie cada relatório parcial enviado.",
            timing: PARTIAL_REPORT_TIMING,
          },
          {
            icon: CalendarPlus,
            title: "Termos aditivos",
            description:
              "Avalie os critérios de renovação e, se aprovar, anexe o aditivo assinado com o novo período.",
            timing: EXTENSION_TIMING,
          },
        ],
      },
      {
        label: "Finalização",
        steps: [
          {
            icon: Flag,
            title: "Conclua ou encerre",
            description:
              "Marque como concluído a partir da data de término ou encerre antecipadamente antes dela.",
          },
          {
            icon: FileCheck,
            title: "Documentos finais",
            description:
              "Avalie o termo de realização e o relatório final (e o termo de rescisão, se houve encerramento antecipado).",
          },
          {
            icon: Award,
            title: "Conceda as horas",
            description: `Defina as horas complementares do estágio (${HOURS_CAP === null ? "todas contam" : `até ${HOURS_CAP} h contam`} para as complementares).`,
          },
        ],
      },
    ],
  };
}
