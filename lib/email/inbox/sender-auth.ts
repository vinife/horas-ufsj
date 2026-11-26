/**
 * Confere se o remetente (From) foi autenticado pelo servidor que RECEBEU o
 * e-mail, via o cabeçalho `Authentication-Results` (RFC 8601). Sem isso,
 * qualquer um poderia forjar o From de um aluno.
 *
 * Só vale o cabeçalho adicionado pelo nosso servidor: o primeiro (mais acima)
 * cujo authserv-id é o configurado (ex.: "mx.google.com" no Gmail/Workspace).
 * Sem authserv-id configurado, nada é confiável (falha fechada): um cabeçalho
 * qualquer pode ter vindo pronto do remetente.
 */

export type HeaderLine = { key: string; line: string };

function domainOf(address: string) {
  return address.split("@")[1]?.toLowerCase() ?? "";
}

/** Alinhamento relaxado (DMARC): mesmo domínio ou subdomínio. */
function aligned(signingDomain: string, fromDomain: string) {
  const d = signingDomain.toLowerCase();
  return fromDomain === d || fromDomain.endsWith(`.${d}`) || d.endsWith(`.${fromDomain}`);
}

function headerValue(line: string) {
  // "Authentication-Results: valor" (com possíveis quebras de linha dobradas)
  return line.replace(/^[^:]+:/, "").replace(/\r?\n[ \t]+/g, " ").trim();
}

export function pickTrustedAuthResults(headerLines: readonly HeaderLine[], authservId?: string) {
  if (!authservId?.trim()) return null;
  const values = headerLines
    .filter((h) => h.key.toLowerCase() === "authentication-results")
    .map((h) => headerValue(h.line));
  const wanted = authservId.toLowerCase();
  return (
    values.find((value) => value.split(";")[0]?.trim().split(/\s+/)[0]?.toLowerCase() === wanted) ??
    null
  );
}

export function isSenderAuthenticated(
  headerLines: readonly HeaderLine[],
  fromAddress: string,
  authservId?: string,
): boolean {
  const value = pickTrustedAuthResults(headerLines, authservId);
  const fromDomain = domainOf(fromAddress);
  if (!value || !fromDomain) return false;

  // Cada resultado vem separado por ";" — o primeiro pedaço é o authserv-id.
  for (const result of value.split(";").slice(1)) {
    const text = result.trim().toLowerCase();
    if (/^dmarc=pass\b/.test(text)) {
      const headerFrom = /header\.from=([^\s;]+)/.exec(text)?.[1];
      if (!headerFrom || aligned(headerFrom, fromDomain)) return true;
    }
    if (/^dkim=pass\b/.test(text)) {
      const signingDomain = /header\.d=([^\s;]+)/.exec(text)?.[1];
      if (signingDomain && aligned(signingDomain, fromDomain)) return true;
    }
  }
  return false;
}
