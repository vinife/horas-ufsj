import { describe, expect, test } from "bun:test";
import { auditCsvHeader, auditCsvRow, csvCell } from "./csv";

describe("CSV da auditoria", () => {
  test("escapa separador, aspas e quebras de linha", () => {
    expect(csvCell('a;b "c"\nd')).toBe('"a;b ""c""\nd"');
    expect(csvCell(null)).toBe("");
    expect(csvCell({ status: { before: "A", after: "B" } })).toBe('"{""status"":{""before"":""A"",""after"":""B""}}"');
  });

  test("neutraliza fórmulas de planilha", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+55 32")).toBe("'+55 32");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  });

  test("cabeçalho com BOM e data no fuso de São Paulo", () => {
    expect(auditCsvHeader().startsWith("﻿Sequência;")).toBe(true);
    const row = auditCsvRow({
      seq: "1",
      occurredAt: "2026-11-26T15:00:00.000Z",
      actorType: "user",
      actorLabel: "Ana",
      actorId: "u1",
      action: "certificate.review",
      entityType: "Certificate",
      entityId: "c1",
      outcome: "success",
      changes: null,
      metadata: null,
      ip: null,
      userAgent: null,
      requestId: null,
      hash: "h",
    });
    expect(row).toContain("2026-11-26 12:00:00");
    expect(row.endsWith("\r\n")).toBe(true);
  });
});
