import { describe, expect, test } from "bun:test";
import { getDueReminders } from "./reminders";
import type { InternshipRuleInput } from "./rules";

function internship(
  overrides: Partial<InternshipRuleInput> = {},
): InternshipRuleInput {
  return {
    status: "ACTIVE",
    start: "2026-01-10",
    end: "2026-12-31",
    finalizedAt: null,
    documents: [],
    ...overrides,
  };
}

// Meio-dia evita que o fuso do servidor mude o dia de "hoje".
function day(iso: string) {
  return new Date(`${iso}T12:00:00`);
}

describe("getDueReminders", () => {
  test("returns nothing while no deadline is due", () => {
    expect(getDueReminders(internship(), day("2026-03-01"))).toEqual([]);
  });

  // Relatório do ciclo de julho já enviado: em dezembro só resta o aditivo.
  const julyReportSent = internship({
    documents: [{ kind: "PARTIAL_REPORT", status: "APPROVED" }],
  });

  test("reminds about the extension window while it is open", () => {
    const reminders = getDueReminders(julyReportSent, day("2026-12-05"));
    expect(reminders).toHaveLength(1);
    expect(reminders[0].kind).toBe("EXTENSION_WINDOW");
    // A chave do lembrete é o fim da janela: 2 semanas antes do término.
    expect(reminders[0].dueDate.toISOString()).toBe("2026-12-17T00:00:00.000Z");
    expect(reminders[0].message).toContain("17/12/2026");
  });

  test("does not remind before the window opens or after it closes", () => {
    expect(getDueReminders(julyReportSent, day("2026-12-02"))).toEqual([]);
    expect(getDueReminders(julyReportSent, day("2026-12-18"))).toEqual([]);
  });

  test("reminds about both deadlines when both are due", () => {
    const kinds = getDueReminders(internship(), day("2026-12-05")).map(
      (reminder) => reminder.kind,
    );
    expect(kinds).toEqual(["EXTENSION_WINDOW", "PARTIAL_REPORT"]);
  });

  test("reminds about a partial report once a 6-month cycle is complete", () => {
    const reminders = getDueReminders(internship(), day("2026-07-15"));
    expect(reminders).toHaveLength(1);
    expect(reminders[0].kind).toBe("PARTIAL_REPORT");
    expect(reminders[0].dueDate.toISOString()).toBe("2026-07-10T00:00:00.000Z");
    expect(reminders[0].message).toContain("10/07/2026");
  });

  test("skips the partial report already sent for the cycle", () => {
    const sent = internship({
      documents: [{ kind: "PARTIAL_REPORT", status: "PENDING" }],
    });
    expect(getDueReminders(sent, day("2026-07-15"))).toEqual([]);
  });

  test("keeps reminding when the partial report was rejected", () => {
    const rejected = internship({
      documents: [{ kind: "PARTIAL_REPORT", status: "REJECTED" }],
    });
    expect(getDueReminders(rejected, day("2026-07-15"))).toHaveLength(1);
  });

  test("only active internships get reminders", () => {
    for (const status of ["PENDING", "REJECTED", "COMPLETED", "TERMINATED"] as const) {
      expect(
        getDueReminders(internship({ status }), day("2026-12-05")),
      ).toEqual([]);
    }
  });
});
