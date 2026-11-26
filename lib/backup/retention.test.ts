import { describe, expect, test } from "bun:test";
import { applyRetention, backupFileName, isoWeekKey, parseBackupFileName } from "./retention";

const DAY = 86_400_000;

function daily(from: string, count: number) {
  const start = new Date(from).getTime();
  return Array.from({ length: count }, (_, i) => {
    const createdAt = new Date(start - i * DAY);
    return { name: backupFileName(createdAt, true), createdAt };
  });
}

describe("nomes de arquivo", () => {
  test("ida e volta em UTC", () => {
    const date = new Date("2026-11-26T06:00:05Z");
    const name = backupFileName(date, true);
    expect(name).toBe("horas-20261126T060005Z.dump.enc");
    expect(parseBackupFileName(name)?.toISOString()).toBe(date.toISOString());
    expect(parseBackupFileName(backupFileName(date, false))?.getTime()).toBe(date.getTime());
  });
  test("ignora arquivos que não são backups", () => {
    expect(parseBackupFileName("notas.txt")).toBeNull();
    expect(parseBackupFileName("horas-2026.dump")).toBeNull();
  });
});

describe("isoWeekKey", () => {
  test("virada de ano segue a ISO 8601", () => {
    expect(isoWeekKey(new Date("2026-12-31T12:00:00Z"))).toBe("2026-W53");
    expect(isoWeekKey(new Date("2027-01-03T12:00:00Z"))).toBe("2026-W53");
    expect(isoWeekKey(new Date("2027-01-04T12:00:00Z"))).toBe("2027-W01");
  });
});

describe("applyRetention", () => {
  test("sete diários, quatro semanais e seis mensais em um ano de backups", () => {
    const entries = daily("2026-11-26T06:00:00Z", 365);
    const { keep, remove } = applyRetention(entries, { daily: 7, weekly: 4, monthly: 6 });
    const kept = keep.map((entry) => entry.createdAt.toISOString().slice(0, 10));

    // últimos 7 dias
    for (let i = 0; i < 7; i++) expect(kept).toContain(new Date(Date.parse("2026-11-26") - i * DAY).toISOString().slice(0, 10));
    // mais recente de cada mês, 6 meses: nov (26), out (31), set (30), ago (31), jul (31), jun (30)
    for (const day of ["2026-10-31", "2026-09-30", "2026-08-31", "2026-07-31", "2026-06-30"]) expect(kept).toContain(day);
    expect(kept).not.toContain("2026-05-31");
    // nada além do previsto (7 diários + semanas/meses que não coincidem)
    expect(keep.length).toBeLessThanOrEqual(7 + 4 + 6);
    expect(keep.length + remove.length).toBe(365);
  });

  test("nunca apaga o mais recente, mesmo com tudo zerado", () => {
    const entries = daily("2026-11-26T06:00:00Z", 3);
    const { keep } = applyRetention(entries, { daily: 0, weekly: 0, monthly: 0 });
    expect(keep.map((entry) => entry.name)).toEqual([entries[0].name]);
  });

  test("dois backups no mesmo dia: mantém o mais novo", () => {
    const a = { name: "a", createdAt: new Date("2026-11-26T06:00:00Z") };
    const b = { name: "b", createdAt: new Date("2026-11-26T15:00:00Z") };
    const { keep, remove } = applyRetention([a, b], { daily: 1, weekly: 0, monthly: 0 });
    expect(keep.map((entry) => entry.name)).toEqual(["b"]);
    expect(remove.map((entry) => entry.name)).toEqual(["a"]);
  });
});
