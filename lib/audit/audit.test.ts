import { describe, expect, test } from "bun:test";
import { buildAuditRow } from "./audit";
import { contextFromHeaders, runWithRequestContext, setContextActor, setProcessActor } from "./context";
import { diffChanges } from "./diff";
import { isSecretField, maskEmail, REDACTED, redactDeep } from "./redact";

const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name.toLowerCase()] ?? null });

describe("contexto da requisição", () => {
  test("usa o X-Request-Id do Caddy e o primeiro IP do X-Forwarded-For", () => {
    const context = contextFromHeaders(
      headers({ "x-request-id": "3f2c1a9e-0000-4000-8000-000000000000", "x-forwarded-for": "200.1.2.3, 10.0.0.1", "user-agent": "Firefox" }),
      "reviewCertificateAction",
    );
    expect(context).toMatchObject({
      requestId: "3f2c1a9e-0000-4000-8000-000000000000",
      ip: "200.1.2.3",
      userAgent: "Firefox",
      operation: "reviewCertificateAction",
      actor: null,
    });
  });

  test("gera um id novo quando o recebido é inválido", () => {
    const context = contextFromHeaders(headers({ "x-request-id": "<script>" }));
    expect(context.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("o evento herda actor, IP e requestId da requisição", async () => {
    const context = contextFromHeaders(headers({ "x-request-id": "req-12345678", "x-forwarded-for": "200.1.2.3" }));
    const row = await runWithRequestContext(context, async () => {
      setContextActor({ type: "user", id: "admin-1", label: "Prof. Ana" });
      return buildAuditRow({ action: "certificate.review", entityType: "Certificate", entityId: "c1" });
    });
    expect(row).toMatchObject({
      actorType: "user",
      actorId: "admin-1",
      actorLabel: "Prof. Ana",
      ip: "200.1.2.3",
      requestId: "req-12345678",
      outcome: "success",
    });
  });

  test("fora de requisição vale o actor do processo", () => {
    setProcessActor({ type: "worker", label: "mail-worker" });
    expect(buildAuditRow({ action: "mail.send.failed" })).toMatchObject({ actorType: "worker", actorLabel: "mail-worker", ip: null });
    setProcessActor({ type: "system", label: "sistema" });
  });

  test("recusa ação fora do padrão dominio.entidade.verbo", () => {
    expect(() => buildAuditRow({ action: "Aprovou certificado" })).toThrow(/fora do padrão/);
  });
});

describe("redação", () => {
  test("reconhece campos secretos pelo nome", () => {
    for (const field of ["pass", "password", "oauthClientSecret", "oauthRefreshToken", "serviceAccountPrivateKey", "boxes.COMPLEMENTAR.pass", "apiKey"]) {
      expect(isSecretField(field)).toBe(true);
    }
    for (const field of ["status", "hours", "user", "host", "key", "entityKey"]) {
      expect(isSecretField(field)).toBe(false);
    }
  });

  test("metadata nunca leva segredos nem textos enormes", () => {
    const row = buildAuditRow({
      action: "settings.mail.smtp.update",
      metadata: { smtp: { user: "u", pass: "segredo" }, nota: "x".repeat(2000) },
    });
    const metadata = row.metadata as { smtp: { pass: string; user: string }; nota: string };
    expect(metadata.smtp).toEqual({ user: "u", pass: REDACTED });
    expect(metadata.nota.length).toBeLessThanOrEqual(501);
    expect(JSON.stringify(row)).not.toContain("segredo");
  });

  test("mascara e-mails", () => {
    expect(maskEmail("ana.silva@ufsj.edu.br")).toBe("a***@ufsj.edu.br");
    expect(maskEmail(null)).toBeNull();
  });

  test("redactDeep converte datas e bigint", () => {
    expect(redactDeep({ at: new Date("2026-01-01T00:00:00Z"), seq: BigInt(5) })).toEqual({ at: "2026-01-01T00:00:00.000Z", seq: "5" });
  });
});

describe("diffChanges", () => {
  test("só os campos alterados, com antes e depois", () => {
    const changes = diffChanges(
      { status: "PENDING", hours: null, title: "Curso", updatedAt: new Date(1) },
      { status: "APPROVED", hours: 20, title: "Curso", updatedAt: new Date(2) },
      { fields: ["status", "hours", "title"] },
    );
    expect(changes).toEqual({
      status: { before: "PENDING", after: "APPROVED" },
      hours: { before: null, after: 20 },
    });
  });

  test("segredo alterado aparece só como [REDACTED]", () => {
    expect(diffChanges({ pass: "antiga" }, { pass: "nova" })).toEqual({ pass: { before: REDACTED, after: REDACTED } });
  });

  test("datas iguais não contam como alteração", () => {
    expect(diffChanges({ end: new Date("2026-05-01") }, { end: new Date("2026-05-01") })).toEqual({});
  });
});
