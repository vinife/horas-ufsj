// Lembretes de prazo do estágio enviados ao aluno (RF23).
// Módulo puro: não acessa o banco, para poder ser testado isoladamente.
import {
  canSubmitPartialReport,
  formatRuleDate,
  getExtensionWindow,
  getNextPartialReportDate,
  isWithinExtensionWindow,
  type InternshipRuleInput,
} from "./rules";

export type InternshipReminderKind = "EXTENSION_WINDOW" | "PARTIAL_REPORT";

export type DueReminder = {
  kind: InternshipReminderKind;
  /** Identifica o prazo: o mesmo (kind, dueDate) nunca é avisado duas vezes. */
  dueDate: Date;
  headline: string;
  message: string;
};

/** Prazos do estágio que o aluno precisa cumprir hoje. */
export function getDueReminders(
  internship: InternshipRuleInput,
  now: Date = new Date(),
): DueReminder[] {
  if (internship.status !== "ACTIVE") return [];

  const reminders: DueReminder[] = [];

  if (internship.end && isWithinExtensionWindow(internship.end, now)) {
    const { closesAt } = getExtensionWindow(internship.end);
    reminders.push({
      kind: "EXTENSION_WINDOW",
      dueDate: closesAt,
      headline: "Prazo do Termo Aditivo aberto",
      message: `Seu estágio termina em ${formatRuleDate(internship.end)}. Se for renová-lo, envie o Termo Aditivo pelo sistema até ${formatRuleDate(closesAt)}.`,
    });
  }

  if (canSubmitPartialReport(internship, now)) {
    const cycleEnd = getNextPartialReportDate(internship);
    if (cycleEnd) {
      reminders.push({
        kind: "PARTIAL_REPORT",
        dueDate: cycleEnd,
        headline: "Relatório parcial pendente",
        message: `Você completou mais um ciclo de 6 meses de estágio em ${formatRuleDate(cycleEnd)}. Envie o relatório parcial pelo sistema.`,
      });
    }
  }

  return reminders;
}
