import { describe, expect, test } from "bun:test";
import { redactForLog } from "./logger";
import { buildTransportOptions } from "./transport";

const server = { host: "smtp.x", port: 587, secure: false };

describe("buildTransportOptions", () => {
  test("none: sem auth", () => {
    const options = buildTransportOptions({ ...server, auth: { mode: "none" } });
    expect(options.auth).toBeUndefined();
    expect(options).toMatchObject(server);
  });

  test("login: usuário e senha", () => {
    const options = buildTransportOptions({
      ...server,
      auth: { mode: "login", user: "u", pass: "p" },
    });
    expect(options.auth).toEqual({ user: "u", pass: "p" });
  });

  test("oauth2: refresh token", () => {
    const options = buildTransportOptions({
      ...server,
      auth: {
        mode: "oauth2",
        user: "u",
        clientId: "id",
        clientSecret: "s",
        refreshToken: "r",
      },
    });
    expect(options.auth).toEqual({
      type: "OAuth2",
      user: "u",
      clientId: "id",
      clientSecret: "s",
      refreshToken: "r",
    });
  });

  test("service-account: XOAUTH2 2-legged", () => {
    const options = buildTransportOptions({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { mode: "service-account", user: "u", serviceClient: "1", privateKey: "k" },
    });
    expect(options.secure).toBe(true);
    expect(options.auth).toEqual({
      type: "OAuth2",
      user: "u",
      serviceClient: "1",
      privateKey: "k",
    });
  });
});

describe("redactForLog", () => {
  test("esconde campos de segredo", () => {
    expect(
      redactForLog({ user: "u", pass: "p", nested: { refreshToken: "t", ok: 1 } }),
    ).toEqual({ user: "u", pass: "[REDACTED]", nested: { refreshToken: "[REDACTED]", ok: 1 } });
  });
});
