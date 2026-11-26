import { describe, expect, test } from "bun:test";
import { isSenderAuthenticated, type HeaderLine } from "./sender-auth";

const FROM = "ana@aluno.ufsj.edu.br";
const ID = "mx.google.com";
const ar = (value: string): HeaderLine => ({
  key: "authentication-results",
  line: `Authentication-Results: ${value}`,
});

describe("isSenderAuthenticated", () => {
  test("dmarc=pass alinhado", () => {
    expect(isSenderAuthenticated([ar("mx.google.com; dmarc=pass header.from=aluno.ufsj.edu.br")], FROM, ID)).toBe(true);
  });

  test("dkim=pass com domínio pai (alinhamento relaxado)", () => {
    expect(isSenderAuthenticated([ar("mx.google.com; dkim=pass header.d=ufsj.edu.br")], FROM, ID)).toBe(true);
  });

  test("dkim=pass de outro domínio não serve", () => {
    expect(isSenderAuthenticated([ar("mx.google.com; dkim=pass header.d=gmail.com")], FROM, ID)).toBe(false);
  });

  test("sem cabeçalho ou com falha", () => {
    expect(isSenderAuthenticated([], FROM, ID)).toBe(false);
    expect(isSenderAuthenticated([ar("mx.google.com; dmarc=fail header.from=aluno.ufsj.edu.br")], FROM, ID)).toBe(false);
  });

  test("sem authserv-id configurado, nada é confiável", () => {
    expect(isSenderAuthenticated([ar("mx.google.com; dmarc=pass header.from=aluno.ufsj.edu.br")], FROM)).toBe(false);
  });

  test("só vale o primeiro cabeçalho com o authserv-id do nosso servidor", () => {
    // O de baixo veio pronto do remetente (forjado).
    const headers = [
      ar("mx.google.com; dmarc=fail header.from=aluno.ufsj.edu.br"),
      ar("atacante.com; dmarc=pass header.from=aluno.ufsj.edu.br"),
    ];
    expect(isSenderAuthenticated(headers, FROM, ID)).toBe(false);
    expect(isSenderAuthenticated([headers[1]], FROM, "mx.google.com")).toBe(false);
  });

  test("cabeçalho dobrado em várias linhas", () => {
    const folded: HeaderLine = {
      key: "authentication-results",
      line: "Authentication-Results: mx.google.com;\r\n       dkim=pass header.i=@ufsj.edu.br header.d=ufsj.edu.br",
    };
    expect(isSenderAuthenticated([folded], FROM, ID)).toBe(true);
  });
});
