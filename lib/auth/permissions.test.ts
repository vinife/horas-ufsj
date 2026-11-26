import { describe, expect, test } from "bun:test";
import {
  EMPTY_ADMIN_PERMISSIONS,
  hasAnyAdminPermission,
  toAdminPermissions,
} from "./permissions";

describe("permissões de professor", () => {
  test("sem nenhuma permissão", () => {
    expect(hasAnyAdminPermission(EMPTY_ADMIN_PERMISSIONS)).toBe(false);
  });

  test("qualquer modalidade conta como permissão", () => {
    for (const key of Object.keys(EMPTY_ADMIN_PERMISSIONS)) {
      expect(
        hasAnyAdminPermission({ ...EMPTY_ADMIN_PERMISSIONS, [key]: true }),
      ).toBe(true);
    }
  });

  test("converte valores do banco/formulário em booleanos", () => {
    expect(
      toAdminPermissions({
        canManageComplementar: 1,
        canManageExtensao: null,
        canManageEstagio: "sim",
      }),
    ).toEqual({
      canManageComplementar: true,
      canManageExtensao: false,
      canManageEstagio: true,
      canManageUsers: false,
      canViewAuditLog: false,
    });
  });
});
