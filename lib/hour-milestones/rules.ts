// Regras dos marcos de horas (IN 01/2024 CCOMP + regulamento de extensão).
// Módulo puro: não acessa o banco, para poder ser testado isoladamente.
import { COMPLEMENTAR_HOUR_TYPE_CAPS } from "@/lib/constants/complementar-hour-types";

export type MilestoneKind = "COMPLEMENTAR" | "EXTENSAO" | "ESTAGIO";

export type MilestoneCertificate = {
  certificatetype: "COMPLEMENTAR" | "EXTENSAO";
  status: "PENDING" | "APPROVED" | "REJECTED";
  hours: number | null;
  internshipId: string | null;
  extensionProjectId: string | null;
};

export type HourTotals = {
  complementar: number;
  extensao: number;
  estagio: number;
};

export type MilestoneLimits = {
  complementar: number;
  extensao: number;
  estagio: number;
};

/** Complementares: Art. 2º; Estágio: teto do Anexo I. */
export const DEFAULT_MILESTONE_LIMITS: MilestoneLimits = {
  complementar: 270,
  extensao: 330,
  estagio: COMPLEMENTAR_HOUR_TYPE_CAPS.ESTAGIO_NAO_OBRIGATORIO_TRAINEE ?? 180,
};

/**
 * Soma as horas aprovadas por tipo. As horas de estágio contam para as
 * complementares, mas só até o teto de estágio.
 */
export function computeHourTotals(
  certs: MilestoneCertificate[],
  estagioCap: number,
): HourTotals {
  let complementar = 0;
  let extensao = 0;
  let estagio = 0;

  for (const cert of certs) {
    if (cert.status !== "APPROVED" || cert.hours === null) continue;

    if (cert.internshipId !== null) {
      estagio += cert.hours;
    } else if (cert.certificatetype === "COMPLEMENTAR") {
      complementar += cert.hours;
    } else if (cert.extensionProjectId !== null) {
      extensao += cert.hours;
    }
  }

  return {
    complementar: complementar + Math.min(estagio, estagioCap),
    extensao,
    estagio,
  };
}

export function reachedMilestones(
  totals: HourTotals,
  limits: MilestoneLimits,
): MilestoneKind[] {
  const reached: MilestoneKind[] = [];
  if (totals.complementar >= limits.complementar) reached.push("COMPLEMENTAR");
  if (totals.extensao >= limits.extensao) reached.push("EXTENSAO");
  if (totals.estagio >= limits.estagio) reached.push("ESTAGIO");
  return reached;
}
