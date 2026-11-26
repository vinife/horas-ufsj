import { describe, expect, test } from "bun:test";
import { EMAIL_TEMPLATES, renderTemplate, renderTemplatePreview } from "./template-definitions";
import { adminDigestEmail, studentStatusUpdateEmail } from "./templates";

describe("templates de e-mail", () => {
  test("valores são escapados e variáveis desconhecidas ficam como estão", () => {
    const { subject, html } = renderTemplate(
      "studentStatus",
      { subject: "Oi {{nome}} {{xyz}}", title: "{{status}}", body: "Olá, **{{nome}}**\nlinha 2\n\n{{xyz}}" },
      { nome: "<script>alert(1)</script>", status: "Aprovado" },
    );
    expect(subject).toBe("Oi <script>alert(1)</script> {{xyz}}");
    expect(html).toContain("<strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong><br>linha 2");
    expect(html).not.toContain("<script>");
    expect(html).toContain("<p>{{xyz}}</p>");
  });

  test("marcação digitada pelo admin também é escapada", () => {
    const { html } = renderTemplate(
      "studentStatus",
      { subject: "s", title: "t", body: "<img src=x onerror=alert(1)>" },
      {},
    );
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  test("texto padrão do aviso ao aluno", () => {
    const { subject, html } = studentStatusUpdateEmail({
      studentName: "Ana",
      itemLabel: "Certificado",
      statusHeadline: "Aprovado",
      message: "20 horas",
    });
    expect(subject).toBe("[Horas UFSJ] Certificado — Aprovado");
    expect(html).toContain("Olá, Ana,");
    expect(html).toContain("<strong>Certificado</strong>");
  });

  test("resumo dos admins: tabela entra como bloco e o plural é calculado", () => {
    const { subject, html } = adminDigestEmail({
      adminName: "Carlos",
      sections: [{ label: "Extensão & cia", newCount: 1, pendingCount: 2 }],
    });
    expect(subject).toBe("[Horas UFSJ] 1 novidade para avaliar");
    expect(html).toContain("<table");
    expect(html).not.toContain("<p>\n    <table");
    expect(html).toContain("Extensão &amp; cia");
  });

  test("prévia usa os dados fictícios de cada variável", () => {
    for (const template of Object.values(EMAIL_TEMPLATES)) {
      const { subject } = renderTemplatePreview(template.id, template.defaults);
      expect(subject).not.toContain("{{");
    }
  });
});
