import { describe, expect, test } from "bun:test";
import {
  computeHourTotals,
  DEFAULT_MILESTONE_LIMITS,
  reachedMilestones,
  type MilestoneCertificate,
} from "./rules";

const ESTAGIO_CAP = DEFAULT_MILESTONE_LIMITS.estagio;

function cert(overrides: Partial<MilestoneCertificate>): MilestoneCertificate {
  return {
    certificatetype: "COMPLEMENTAR",
    status: "APPROVED",
    hours: 0,
    internshipId: null,
    extensionProjectId: null,
    ...overrides,
  };
}

describe("computeHourTotals", () => {
  test("sums only approved certificates per kind", () => {
    const totals = computeHourTotals(
      [
        cert({ hours: 100 }),
        cert({ hours: 50 }),
        cert({ certificatetype: "EXTENSAO", hours: 200, extensionProjectId: "p1" }),
        cert({ hours: 90, internshipId: "i1" }),
      ],
      ESTAGIO_CAP,
    );
    expect(totals).toEqual({ complementar: 240, extensao: 200, estagio: 90 });
  });

  test("ignores non-approved and null-hours certificates", () => {
    const totals = computeHourTotals(
      [
        cert({ status: "PENDING", hours: 100 }),
        cert({ status: "REJECTED", hours: 100 }),
        cert({ hours: null }),
      ],
      ESTAGIO_CAP,
    );
    expect(totals).toEqual({ complementar: 0, extensao: 0, estagio: 0 });
  });

  test("caps internship contribution to complementar at 180", () => {
    const totals = computeHourTotals(
      [cert({ hours: 100 }), cert({ hours: 250, internshipId: "i1" })],
      ESTAGIO_CAP,
    );
    expect(totals.complementar).toBe(280);
    expect(totals.estagio).toBe(250);
  });

  test("ignores EXTENSAO certificates without extensionProjectId", () => {
    const totals = computeHourTotals(
      [cert({ certificatetype: "EXTENSAO", hours: 300 })],
      ESTAGIO_CAP,
    );
    expect(totals.extensao).toBe(0);
  });
});

describe("reachedMilestones", () => {
  test("detects milestone already exceeded", () => {
    expect(
      reachedMilestones(
        { complementar: 300, extensao: 330, estagio: 179 },
        DEFAULT_MILESTONE_LIMITS,
      ),
    ).toEqual(["COMPLEMENTAR", "EXTENSAO"]);
  });

  test("reaches estagio at exactly 180", () => {
    expect(
      reachedMilestones(
        { complementar: 0, extensao: 0, estagio: 180 },
        DEFAULT_MILESTONE_LIMITS,
      ),
    ).toEqual(["ESTAGIO"]);
  });
});
