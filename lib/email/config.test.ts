import { describe, expect, test } from "bun:test";
import { deepMerge } from "@/lib/settings/core";
import { inboxesSetting, type InboxesSetting } from "@/lib/settings/definitions/mail-inboxes";
import { smtpSetting, type SmtpSetting } from "@/lib/settings/definitions/mail-smtp";
import { resolveInboxes, resolveSendConfig } from "./config";

function smtp(overrides: Partial<SmtpSetting>): SmtpSetting {
  return { ...smtpSetting.defaults(), host: "smtp.exemplo.com", from: "Sistema <horas@ufsj.edu.br>", ...overrides };
}

function inboxes(overrides: Partial<InboxesSetting["boxes"]["COMPLEMENTAR"]>, global: Partial<InboxesSetting> = {}) {
  const base = inboxesSetting.defaults();
  return {
    ...base,
    authservId: "mx.google.com",
    ...global,
    boxes: { ...base.boxes, COMPLEMENTAR: { ...base.boxes.COMPLEMENTAR, ...overrides } },
  };
}

describe("resolveSendConfig", () => {
  test("Mailpit: sem autenticação e sem TLS", () => {
    expect(resolveSendConfig(smtp({ port: 1025, authMode: "none", security: "none" }))).toEqual({
      enabled: true,
      from: "Sistema <horas@ufsj.edu.br>",
      smtp: {
        host: "smtp.exemplo.com",
        port: 1025,
        secure: false,
        ignoreTLS: true,
        auth: { mode: "none" },
      },
    });
  });

  test("SSL direto na 465", () => {
    const config = resolveSendConfig(
      smtp({ port: 465, security: "ssl", user: "u", pass: "p" }),
    );
    expect(config.enabled && config.smtp.secure).toBe(true);
  });

  test("sem usuário e senha o envio fica desativado, sem lançar erro", () => {
    expect(resolveSendConfig(smtp({ authMode: "login" }))).toEqual({
      enabled: false,
      issues: ["Informe o usuário do SMTP.", "Informe a senha do SMTP."],
    });
  });

  test("sem servidor e remetente lista as pendências", () => {
    const config = resolveSendConfig({ ...smtpSetting.defaults(), authMode: "none" });
    expect(config).toEqual({
      enabled: false,
      issues: ["Informe o servidor SMTP.", "Informe o remetente."],
    });
  });

  test("desativado nas configurações", () => {
    expect(resolveSendConfig(smtp({ enabled: false })).enabled).toBe(false);
  });

  test("oauth2 usa o endereço do remetente como usuário", () => {
    const config = resolveSendConfig(
      smtp({
        authMode: "oauth2",
        oauthClientId: "id",
        oauthClientSecret: "secret",
        oauthRefreshToken: "refresh",
      }),
    );
    expect(config.enabled && config.smtp.auth).toEqual({
      mode: "oauth2",
      user: "horas@ufsj.edu.br",
      clientId: "id",
      clientSecret: "secret",
      refreshToken: "refresh",
    });
  });

  test("service-account aceita chave com \\n escapado", () => {
    const config = resolveSendConfig(
      smtp({
        authMode: "service-account",
        serviceAccountClientId: "123",
        serviceAccountPrivateKey: "-----BEGIN-----\\nabc\\n-----END-----",
      }),
    );
    expect(config.enabled && config.smtp.auth).toMatchObject({
      serviceClient: "123",
      privateKey: "-----BEGIN-----\nabc\n-----END-----",
    });
  });
});

describe("resolveInboxes", () => {
  const complete = {
    enabled: true,
    host: "imap.exemplo.com",
    user: "conta@ufsj.edu.br",
    pass: "segredo",
  };

  test("caixa completa vira configuração de leitura", () => {
    const { mailboxes, statuses } = resolveInboxes(inboxes(complete));
    expect(mailboxes).toEqual([
      {
        id: "complementar",
        modality: "COMPLEMENTAR",
        importerEmail: "atvcomp_ccomp@ufsj.edu.br",
        host: "imap.exemplo.com",
        port: 993,
        secure: true,
        user: "conta@ufsj.edu.br",
        pass: "segredo",
        folder: "INBOX",
        pollIntervalMs: 60_000,
        requireSenderAuth: true,
        authservId: "mx.google.com",
      },
    ]);
    expect(statuses.find((s) => s.modality === "COMPLEMENTAR")?.active).toBe(true);
  });

  test("sem senha a caixa fica desativada e as outras seguem", () => {
    const { mailboxes, statuses } = resolveInboxes(inboxes({ ...complete, pass: "" }));
    expect(mailboxes).toEqual([]);
    expect(statuses[0]).toMatchObject({ active: false, issues: ["Informe a senha da caixa."] });
  });

  test("verificação do remetente sem authserv-id desativa a caixa (falha fechada)", () => {
    const { mailboxes, statuses } = resolveInboxes(inboxes(complete, { authservId: "" }));
    expect(mailboxes).toEqual([]);
    expect(statuses[0].issues[0]).toContain("authserv-id");
    expect(
      resolveInboxes(inboxes(complete, { authservId: "", requireSenderAuth: false })).mailboxes,
    ).toHaveLength(1);
  });

  test("modalidades ainda não suportadas ficam inativas", () => {
    const base = inboxes({});
    const setting = {
      ...base,
      boxes: { ...base.boxes, EXTENSAO: { ...base.boxes.EXTENSAO, ...complete } },
    };
    const { mailboxes, statuses } = resolveInboxes(setting);
    expect(mailboxes).toEqual([]);
    expect(statuses.find((s) => s.modality === "EXTENSAO")?.issues).toContain(
      "A leitura desta caixa ainda não é suportada.",
    );
  });
});

describe("valores iniciais vindos do .env", () => {
  test("SMTP", () => {
    const value = deepMerge(
      smtpSetting.defaults(),
      smtpSetting.envFallback!({
        MAIL_FROM: "Sistema <horas@ufsj.edu.br>",
        SMTP_HOST: "localhost",
        SMTP_PORT: "1025",
        SMTP_SECURE: "false",
        SMTP_AUTH: "NONE",
        SMTP_PASS: "",
      }),
    );
    expect(value).toMatchObject({
      enabled: true,
      host: "localhost",
      port: 1025,
      security: "starttls",
      authMode: "none",
      pass: "",
      from: "Sistema <horas@ufsj.edu.br>",
    });
  });

  test("valores inválidos no .env são ignorados", () => {
    const value = smtpSetting.envFallback!({ SMTP_PORT: "abc", SMTP_AUTH: "plain", SMTP_SECURE: "talvez" });
    expect(value).toEqual({});
  });

  test("conta de serviço do Drive como alternativa", () => {
    const json = JSON.stringify({ client_id: "999", private_key: "KEY" });
    expect(
      smtpSetting.envFallback!({ GOOGLE_SERVICE_ACCOUNT_BASE64: Buffer.from(json).toString("base64") }),
    ).toMatchObject({ serviceAccountClientId: "999", serviceAccountPrivateKey: "KEY" });
  });

  test("IMAP usa as credenciais do SMTP e o IMAP_MAILBOXES legado", () => {
    const env = {
      MAIL_ENABLED_INBOX: "true",
      IMAP_HOST: "imap.exemplo.com",
      IMAP_POLL_INTERVAL_MS: "120000",
      IMAP_AUTHSERV_ID: "mx.google.com",
      SMTP_USER: "conta@ufsj.edu.br",
      SMTP_PASS: "segredo",
    };
    const fromSmtp = deepMerge(inboxesSetting.defaults(), inboxesSetting.envFallback!(env));
    expect(fromSmtp.authservId).toBe("mx.google.com");
    expect(fromSmtp.boxes.COMPLEMENTAR).toMatchObject({
      enabled: true,
      host: "imap.exemplo.com",
      user: "conta@ufsj.edu.br",
      pass: "segredo",
      pollIntervalSec: 120,
    });

    const legacy = inboxesSetting.envFallback!({
      ...env,
      IMAP_MAILBOXES: JSON.stringify([
        { id: "comp", modality: "COMPLEMENTAR", user: "a@x", pass: "b", folder: "Certs" },
      ]),
    });
    expect(legacy.boxes?.COMPLEMENTAR).toMatchObject({ user: "a@x", pass: "b", folder: "Certs" });
  });
});
