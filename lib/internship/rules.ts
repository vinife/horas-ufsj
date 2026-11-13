// Regras do fluxo de estágio (Art. 4º e 5º do regulamento de estágio).
// Módulo puro: usado tanto pelas rotas da API quanto pelos componentes cliente.
// As datas do estágio vêm de <input type="date"> (meia-noite UTC), então todas
// as comparações são feitas por dia em UTC.

export type InternshipRuleStatus =
  | "PENDING"
  | "REJECTED"
  | "ACTIVE"
  | "COMPLETED"
  | "TERMINATED";

export type InternshipRuleDocumentKind =
  | "PARTIAL_REPORT"
  | "COMPLETION_TERM"
  | "FINAL_REPORT"
  | "TERMINATION_TERM";

type DateInput = Date | string;

export type InternshipRuleInput = {
  status: InternshipRuleStatus;
  start: DateInput | null;
  end: DateInput | null;
  finalizedAt: DateInput | null;
  documents: {
    kind: InternshipRuleDocumentKind;
    status: "PENDING" | "APPROVED" | "REJECTED";
  }[];
};

/** Art. 4º I: o aditivo é enviado entre 4 e 2 semanas antes do término. */
export const EXTENSION_WINDOW_OPENS_DAYS = 28;
export const EXTENSION_WINDOW_CLOSES_DAYS = 14;

/** Art. 5º a: um relatório parcial a cada 6 meses de estágio. */
export const PARTIAL_REPORT_CYCLE_MONTHS = 6;

const DAY_MS = 24 * 60 * 60 * 1000;

function toUtcDay(input: DateInput): Date {
  const date = new Date(input);
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

/** "Hoje" do ponto de vista do calendário local, normalizado como dia UTC. */
function toLocalDay(now: Date): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function addUtcDays(date: Date, days: number) {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Soma meses de calendário, limitando ao último dia do mês (31/08 + 6 = 28/02). */
function addUtcMonths(date: Date, months: number) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
}

export function formatRuleDate(input: DateInput) {
  return toUtcDay(input).toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

// --- Art. 4º: Termo Aditivo ---

export function getExtensionWindow(end: DateInput) {
  const endDay = toUtcDay(end);
  return {
    opensAt: addUtcDays(endDay, -EXTENSION_WINDOW_OPENS_DAYS),
    closesAt: addUtcDays(endDay, -EXTENSION_WINDOW_CLOSES_DAYS),
  };
}

export function isWithinExtensionWindow(
  end: DateInput | null,
  now: Date = new Date(),
) {
  if (!end) return false;
  const today = toLocalDay(now);
  const { opensAt, closesAt } = getExtensionWindow(end);
  return today >= opensAt && today <= closesAt;
}

export function getExtensionWindowMessage(end: DateInput) {
  const { opensAt, closesAt } = getExtensionWindow(end);
  return `O Termo Aditivo só pode ser enviado entre ${formatRuleDate(opensAt)} e ${formatRuleDate(closesAt)} (4 a 2 semanas antes do término).`;
}

/** Art. 4º II: o aditivo precisa estender a data de término vigente. */
export function isValidExtensionEnd(
  currentEnd: DateInput | null,
  nextEnd: DateInput,
) {
  if (!currentEnd) return true;
  return toUtcDay(nextEnd) > toUtcDay(currentEnd);
}

// --- Finalização ---

/** Concluir só a partir da data de término. */
export function canComplete(end: DateInput | null, now: Date = new Date()) {
  if (!end) return false;
  return toLocalDay(now) >= toUtcDay(end);
}

/** Encerramento antecipado só antes da data de término. */
export function canTerminateEarly(
  end: DateInput | null,
  now: Date = new Date(),
) {
  if (!end) return false;
  return toLocalDay(now) < toUtcDay(end);
}

// --- Art. 5º: relatórios ---

/** Quantos ciclos completos de 6 meses existem entre `start` e `until`. */
export function countCompletedCycles(start: DateInput, until: DateInput) {
  const startDay = toUtcDay(start);
  const untilDay = toUtcDay(until);
  let cycles = 0;
  while (
    addUtcMonths(startDay, PARTIAL_REPORT_CYCLE_MONTHS * (cycles + 1)) <=
    untilDay
  ) {
    cycles += 1;
  }
  return cycles;
}

function isFinalized(status: InternshipRuleStatus) {
  return status === "COMPLETED" || status === "TERMINATED";
}

/** Último dia efetivo do estágio: data do encerramento antecipado ou o término. */
export function getEffectiveEnd(internship: InternshipRuleInput) {
  if (internship.status === "TERMINATED" && internship.finalizedAt) {
    return internship.finalizedAt;
  }
  return internship.end;
}

export function getRequiredPartialReports(internship: InternshipRuleInput) {
  const effectiveEnd = getEffectiveEnd(internship);
  if (!internship.start || !effectiveEnd) return 0;
  return countCompletedCycles(internship.start, effectiveEnd);
}

function hasStarted(internship: InternshipRuleInput) {
  return internship.start !== null && internship.status !== "REJECTED";
}

function countDocuments(
  internship: InternshipRuleInput,
  kind: InternshipRuleDocumentKind,
  statuses: ("PENDING" | "APPROVED" | "REJECTED")[],
) {
  return internship.documents.filter(
    (document) => document.kind === kind && statuses.includes(document.status),
  ).length;
}

/** Ciclos de 6 meses já completos até hoje (limitado ao fim efetivo). */
function countCyclesDueToday(internship: InternshipRuleInput, now: Date) {
  if (!internship.start) return 0;
  const effectiveEnd = getEffectiveEnd(internship);
  const today = toLocalDay(now);
  const until =
    effectiveEnd && toUtcDay(effectiveEnd) < today ? effectiveEnd : today;
  return countCompletedCycles(internship.start, until);
}

export function canSubmitPartialReport(
  internship: InternshipRuleInput,
  now: Date = new Date(),
) {
  if (!hasStarted(internship)) return false;
  const submitted = countDocuments(internship, "PARTIAL_REPORT", [
    "PENDING",
    "APPROVED",
  ]);
  return submitted < countCyclesDueToday(internship, now);
}

/** Data a partir da qual o próximo relatório parcial poderá ser enviado. */
export function getNextPartialReportDate(internship: InternshipRuleInput) {
  if (!hasStarted(internship) || !internship.start) return null;
  const submitted = countDocuments(internship, "PARTIAL_REPORT", [
    "PENDING",
    "APPROVED",
  ]);
  const next = addUtcMonths(
    toUtcDay(internship.start),
    PARTIAL_REPORT_CYCLE_MONTHS * (submitted + 1),
  );
  const effectiveEnd = getEffectiveEnd(internship);
  if (effectiveEnd && next > toUtcDay(effectiveEnd)) return null;
  return next;
}

const SINGLE_DOCUMENT_KINDS: InternshipRuleDocumentKind[] = [
  "COMPLETION_TERM",
  "FINAL_REPORT",
  "TERMINATION_TERM",
];

function isSingleDocumentEligible(
  internship: InternshipRuleInput,
  kind: InternshipRuleDocumentKind,
) {
  if (countDocuments(internship, kind, ["PENDING", "APPROVED"]) > 0) {
    return false;
  }
  if (kind === "TERMINATION_TERM") return internship.status === "TERMINATED";
  return isFinalized(internship.status);
}

export function getDocumentIneligibilityReason(
  internship: InternshipRuleInput,
  kind: InternshipRuleDocumentKind,
  now: Date = new Date(),
): string | null {
  if (kind === "PARTIAL_REPORT") {
    if (canSubmitPartialReport(internship, now)) return null;
    if (!hasStarted(internship)) {
      return "O relatório parcial só pode ser enviado após o início do estágio.";
    }
    const next = getNextPartialReportDate(internship);
    return next
      ? `O próximo relatório parcial poderá ser enviado a partir de ${formatRuleDate(next)} (um a cada 6 meses de estágio).`
      : "Não há relatório parcial pendente para este estágio.";
  }

  if (isSingleDocumentEligible(internship, kind)) return null;
  if (countDocuments(internship, kind, ["PENDING", "APPROVED"]) > 0) {
    return "Este documento já foi enviado e está em análise ou aprovado.";
  }
  if (kind === "TERMINATION_TERM") {
    return "O Termo de Rescisão só é enviado em caso de encerramento antecipado.";
  }
  return "Este documento só pode ser enviado após o término ou encerramento do estágio.";
}

export function getEligibleDocumentKinds(
  internship: InternshipRuleInput,
  now: Date = new Date(),
): InternshipRuleDocumentKind[] {
  const kinds: InternshipRuleDocumentKind[] = [];
  if (canSubmitPartialReport(internship, now)) kinds.push("PARTIAL_REPORT");
  for (const kind of SINGLE_DOCUMENT_KINDS) {
    if (isSingleDocumentEligible(internship, kind)) kinds.push(kind);
  }
  return kinds;
}

// --- Art. 5º II: certificado ---

export type CertificateChecklistItem = {
  kind: InternshipRuleDocumentKind;
  required: number;
  approved: number;
};

export function getCertificateChecklist(
  internship: InternshipRuleInput,
): CertificateChecklistItem[] {
  const approvedOf = (kind: InternshipRuleDocumentKind) =>
    countDocuments(internship, kind, ["APPROVED"]);

  const items: CertificateChecklistItem[] = [];
  const requiredPartials = getRequiredPartialReports(internship);
  if (requiredPartials > 0) {
    items.push({
      kind: "PARTIAL_REPORT",
      required: requiredPartials,
      approved: Math.min(approvedOf("PARTIAL_REPORT"), requiredPartials),
    });
  }
  items.push(
    {
      kind: "COMPLETION_TERM",
      required: 1,
      approved: Math.min(approvedOf("COMPLETION_TERM"), 1),
    },
    {
      kind: "FINAL_REPORT",
      required: 1,
      approved: Math.min(approvedOf("FINAL_REPORT"), 1),
    },
  );
  if (internship.status === "TERMINATED") {
    items.push({
      kind: "TERMINATION_TERM",
      required: 1,
      approved: Math.min(approvedOf("TERMINATION_TERM"), 1),
    });
  }
  return items;
}

export function isCertificateReady(internship: InternshipRuleInput) {
  return (
    isFinalized(internship.status) &&
    getCertificateChecklist(internship).every(
      (item) => item.approved >= item.required,
    )
  );
}
