import { describe, expect, test } from "bun:test";
import {
  fileSchema,
  MAX_UPLOAD_SIZE_BYTES,
  reviewCertificateSchema,
  uploadFormDataSchema,
} from "./upload.schema";

function file(name: string, type: string, size = 10) {
  return new File([new Uint8Array(size)], name, { type });
}

describe("fileSchema", () => {
  test("aceita PDF, PNG e JPG", () => {
    expect(fileSchema.safeParse(file("a.pdf", "application/pdf")).success).toBe(true);
    expect(fileSchema.safeParse(file("a.png", "image/png")).success).toBe(true);
    expect(fileSchema.safeParse(file("a.jpeg", "image/jpeg")).success).toBe(true);
  });

  test("aceita pela extensão quando o navegador não informa o tipo", () => {
    expect(fileSchema.safeParse(file("CERT.PDF", "")).success).toBe(true);
  });

  test("recusa arquivo vazio, tipo inválido, tamanho excessivo e não-arquivo", () => {
    expect(fileSchema.safeParse(file("a.pdf", "application/pdf", 0)).success).toBe(false);
    expect(fileSchema.safeParse(file("a.exe", "application/x-msdownload")).success).toBe(false);
    expect(
      fileSchema.safeParse(file("a.pdf", "application/pdf", MAX_UPLOAD_SIZE_BYTES + 1))
        .success,
    ).toBe(false);
    expect(fileSchema.safeParse("a.pdf").success).toBe(false);
  });
});

describe("uploadFormDataSchema", () => {
  const pdf = file("a.pdf", "application/pdf");

  test("horas vazias viram undefined e string numérica vira número", () => {
    expect(uploadFormDataSchema.parse({ file: pdf, hours: " " }).hours).toBeUndefined();
    expect(uploadFormDataSchema.parse({ file: pdf, hours: "20" }).hours).toBe(20);
  });

  test("horas fora de 1–120 ou fracionárias são recusadas", () => {
    for (const hours of ["0", "121", "1.5", "abc"]) {
      expect(uploadFormDataSchema.safeParse({ file: pdf, hours }).success).toBe(false);
    }
  });

  test("título com mais de 120 caracteres é recusado", () => {
    expect(
      uploadFormDataSchema.safeParse({ file: pdf, title: "x".repeat(121) }).success,
    ).toBe(false);
  });
});

describe("reviewCertificateSchema (RF09)", () => {
  test("recusar exige o motivo da recusa", () => {
    const result = reviewCertificateSchema.safeParse({
      decision: "deny",
      hours: 0,
      commentary: "   ",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["commentary"]);
  });

  test("aprovar não exige comentário", () => {
    const result = reviewCertificateSchema.safeParse({
      decision: "allow",
      hours: "30",
      complementarHourType: "MONITORIA",
    });
    expect(result.success).toBe(true);
    expect(result.data?.hours).toBe(30);
  });

  test("tipo de horas inexistente e horas acima de 120 são recusados", () => {
    expect(
      reviewCertificateSchema.safeParse({
        decision: "allow",
        hours: 10,
        complementarHourType: "INEXISTENTE",
      }).success,
    ).toBe(false);
    expect(reviewCertificateSchema.safeParse({ decision: "allow", hours: 121 }).success).toBe(
      false,
    );
  });
});
