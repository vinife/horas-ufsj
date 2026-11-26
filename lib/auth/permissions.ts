export type AdminPermissions = {
  canManageComplementar: boolean;
  canManageExtensao: boolean;
  canManageEstagio: boolean;
  canManageUsers: boolean;
  canViewAuditLog: boolean;
};

export const EMPTY_ADMIN_PERMISSIONS: AdminPermissions = {
  canManageComplementar: false,
  canManageExtensao: false,
  canManageEstagio: false,
  canManageUsers: false,
  canViewAuditLog: false,
};

export function hasAnyAdminPermission(permissions: AdminPermissions) {
  return (
    permissions.canManageComplementar ||
    permissions.canManageExtensao ||
    permissions.canManageEstagio ||
    permissions.canManageUsers ||
    permissions.canViewAuditLog
  );
}

export function toAdminPermissions(input: {
  canManageComplementar?: unknown;
  canManageExtensao?: unknown;
  canManageEstagio?: unknown;
  canManageUsers?: unknown;
  canViewAuditLog?: unknown;
}): AdminPermissions {
  return {
    canManageComplementar: Boolean(input.canManageComplementar),
    canManageExtensao: Boolean(input.canManageExtensao),
    canManageEstagio: Boolean(input.canManageEstagio),
    canManageUsers: Boolean(input.canManageUsers),
    canViewAuditLog: Boolean(input.canViewAuditLog),
  };
}
