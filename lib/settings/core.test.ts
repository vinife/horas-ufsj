import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import {
  changedPaths,
  prepareForSave,
  resolveSetting,
  SecretWithoutKeyError,
  toClientValue,
  type SecretCipher,
} from "./core";
import { decryptSecret, encryptSecret } from "./crypto";
import { hoursSetting } from "./definitions/hours";
import { inboxesSetting } from "./definitions/mail-inboxes";
import { smtpSetting } from "./definitions/mail-smtp";

const key = randomBytes(32);
const cipher: SecretCipher = {
  encrypt: (plain) => encryptSecret(plain, key),
  decrypt: (stored) => decryptSecret(stored, key),
};
const warnings: string[] = [];
const warn = (message: string) => void warnings.push(message);

const env = { SMTP_HOST: "smtp.env", SMTP_USER: "env-user", SMTP_PASS: "env-pass", MAIL_FROM: "env@x" };

describe("resolveSetting", () => {
  test("sem nada salvo: padrão ← .env", () => {
    const value = resolveSetting(smtpSetting, null, env, cipher, warn);
    expect(value).toMatchObject({ host: "smtp.env", user: "env-user", pass: "env-pass", port: 587 });
  });

  test("salvo no banco tem prioridade e o segredo é decifrado", () => {
    const stored = { ...smtpSetting.defaults(), host: "smtp.banco", pass: cipher.encrypt("banco-pass") };
    const value = resolveSetting(smtpSetting, stored, env, cipher, warn);
    expect(value.host).toBe("smtp.banco");
    expect(value.pass).toBe("banco-pass");
    // Campos não secretos do .env não vazam para um valor salvo.
    expect(value.user).toBe("");
  });

  test("segredo vazio no banco cai no .env (servidor sem chave)", () => {
    const stored = { ...smtpSetting.defaults(), host: "smtp.banco", pass: "" };
    expect(resolveSetting(smtpSetting, stored, env, null, warn).pass).toBe("env-pass");
  });

  test("segredo que não decifra vira vazio com aviso", () => {
    warnings.length = 0;
    const stored = { ...smtpSetting.defaults(), pass: encryptSecret("x", randomBytes(32)) };
    const value = resolveSetting(smtpSetting, stored, {}, cipher, warn);
    expect(value.pass).toBe("");
    expect(warnings[0]).toContain("decifrado");
  });

  test("valor salvo inválido cai no .env/padrão sem lançar", () => {
    warnings.length = 0;
    const value = resolveSetting(hoursSetting, { complementarLimit: -5 }, {}, cipher, warn);
    expect(value.complementarLimit).toBe(270);
    expect(warnings).toHaveLength(1);
  });

  test("valor parcial salvo (migração) completa com os padrões", () => {
    const value = resolveSetting(hoursSetting, { complementarLimit: 300 }, {}, cipher, warn);
    expect(value.complementarLimit).toBe(300);
    expect(value.types.MONITORIA.totalCap).toBe(180);
  });
});

describe("prepareForSave", () => {
  const current = { ...smtpSetting.defaults(), host: "a", pass: "atual" };

  test("segredo em branco mantém o atual; auditoria só com os nomes", () => {
    const { value, stored, changedFields } = prepareForSave(
      smtpSetting,
      { ...current, host: "b", pass: "" },
      current,
      { cipher },
    );
    expect(value.pass).toBe("atual");
    expect(changedFields).toEqual(["host"]);
    expect(typeof stored.pass === "string" && stored.pass.startsWith("v1:")).toBe(true);
    expect(JSON.stringify(stored)).not.toContain("atual");
  });

  test("segredo novo substitui e aparece só como nome do campo", () => {
    const { value, changedFields } = prepareForSave(
      smtpSetting,
      { ...current, pass: "nova" },
      current,
      { cipher },
    );
    expect(value.pass).toBe("nova");
    expect(changedFields).toEqual(["pass"]);
  });

  test("apagar segredo explicitamente", () => {
    const { value } = prepareForSave(smtpSetting, { ...current, pass: "" }, current, {
      cipher,
      clearSecrets: ["pass"],
    });
    expect(value.pass).toBe("");
  });

  test("sem chave: digitar segredo é erro; manter não grava o segredo", () => {
    expect(() =>
      prepareForSave(smtpSetting, { ...current, pass: "nova" }, current, { cipher: null }),
    ).toThrow(SecretWithoutKeyError);
    const { stored } = prepareForSave(smtpSetting, { ...current, pass: "" }, current, {
      cipher: null,
    });
    expect(stored.pass).toBe("");
  });

  test("segredos aninhados (caixas de entrada)", () => {
    const base = inboxesSetting.defaults();
    const withPass = {
      ...base,
      boxes: { ...base.boxes, COMPLEMENTAR: { ...base.boxes.COMPLEMENTAR, pass: "imap" } },
    };
    const { stored, changedFields } = prepareForSave(inboxesSetting, withPass, base, { cipher });
    expect(changedFields).toEqual(["boxes.COMPLEMENTAR.pass"]);
    expect(String((stored.boxes as typeof base.boxes).COMPLEMENTAR.pass)).toStartWith("v1:");
  });
});

describe("toClientValue", () => {
  test("segredos nunca vão para o navegador", () => {
    const { value, secrets } = toClientValue(smtpSetting, {
      ...smtpSetting.defaults(),
      pass: "segredo",
      oauthClientSecret: "",
    });
    expect(JSON.stringify(value)).not.toContain("segredo");
    expect(secrets).toEqual({
      pass: true,
      oauthClientSecret: false,
      oauthRefreshToken: false,
      serviceAccountPrivateKey: false,
    });
  });
});

test("changedPaths lista folhas alteradas", () => {
  expect(changedPaths({ a: 1, b: { c: 2, d: 3 } }, { a: 1, b: { c: 5, d: 3 } })).toEqual(["b.c"]);
});
