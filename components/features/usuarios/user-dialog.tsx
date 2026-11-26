"use client";

import { EntityHistory } from "@/components/features/auditoria/entity-history";
import * as React from "react";
import { Button } from "@/components/ds/button";
import { RoleBadge } from "@/components/ds/badges/role-badge";
import { AccessStatusBadge } from "@/components/ds/badges/access-status-badge";
import {
  PERMISSION_KEYS,
  PermissionBadge,
} from "@/components/ds/badges/permission-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import type { ManagedAccessStatus, ManagedUser } from "@/lib/types/users";

type UserDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: ManagedUser | null;
  isSaving: boolean;
  onSave: (payload: {
    userId: string;
    status: ManagedAccessStatus;
    role: "ADMIN" | "STUDENT";
    canManageComplementar?: boolean;
    canManageExtensao?: boolean;
    canManageEstagio?: boolean;
    canManageUsers?: boolean;
    canViewAuditLog?: boolean;
  }) => Promise<void>;
};

export function UserDialog({
  open,
  onOpenChange,
  user,
  isSaving,
  onSave,
}: UserDialogProps) {
  const [status, setStatus] = React.useState<ManagedAccessStatus>("PENDING");
  const [canManageComplementar, setCanManageComplementar] =
    React.useState(false);
  const [canManageExtensao, setCanManageExtensao] = React.useState(false);
  const [canManageEstagio, setCanManageEstagio] = React.useState(false);
  const [canManageUsers, setCanManageUsers] = React.useState(false);
  const [canViewAuditLog, setCanViewAuditLog] = React.useState(false);

  React.useEffect(() => {
    if (!open || !user) return;
    setStatus(user.accessStatus);
    setCanManageComplementar(user.permissions.canManageComplementar);
    setCanManageExtensao(user.permissions.canManageExtensao);
    setCanManageEstagio(user.permissions.canManageEstagio);
    setCanManageUsers(user.permissions.canManageUsers);
    setCanViewAuditLog(user.permissions.canViewAuditLog);
  }, [open, user]);

  const isAdmin = user?.role === "ADMIN";

  const saveDisabled = !user || isSaving;

  const activePermissions = React.useMemo(() => {
    if (!isAdmin) return [];
    return PERMISSION_KEYS.filter((key) => {
      if (key === "canManageComplementar") return canManageComplementar;
      if (key === "canManageExtensao") return canManageExtensao;
      if (key === "canManageEstagio") return canManageEstagio;
      if (key === "canManageUsers") return canManageUsers;
      if (key === "canViewAuditLog") return canViewAuditLog;
      return false;
    });
  }, [
    isAdmin,
    canManageComplementar,
    canManageExtensao,
    canManageEstagio,
    canManageUsers,
    canViewAuditLog,
  ]);

  const handleSave = async () => {
    if (!user) return;

    await onSave({
      userId: user.id,
      status,
      role: user.role,
      ...(isAdmin
        ? {
            canManageComplementar,
            canManageExtensao,
            canManageEstagio,
            canManageUsers,
            canViewAuditLog,
          }
        : {}),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{user?.name ?? "Gerenciar usuário"}</DialogTitle>
          <DialogDescription>
            {user?.email ??
              "Defina o acesso e as permissões deste usuário."}
          </DialogDescription>
        </DialogHeader>

        {!user ? null : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <RoleBadge role={user.role} />
                <AccessStatusBadge status={status} />
              </div>
              {isAdmin ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">
                    Permissões:
                  </span>
                  {activePermissions.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      nenhuma
                    </span>
                  ) : (
                    activePermissions.map((key) => (
                      <PermissionBadge key={key} permission={key} />
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="rounded-lg border p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <h3 className="text-sm font-medium">Bloquear acesso</h3>
                  <p className="text-xs text-muted-foreground">
                    A pessoa não consegue mais entrar no sistema.
                  </p>
                </div>
                <Switch
                  checked={status === "REJECTED"}
                  onCheckedChange={(checked) =>
                    setStatus(checked ? "REJECTED" : "APPROVED")
                  }
                  disabled={isSaving}
                  aria-label="Bloquear usuário"
                />
              </div>
            </div>

            {isAdmin ? (
              <div className="flex flex-col gap-4 rounded-lg border p-4">
                <h3 className="text-sm font-medium">
                  Permissões do administrador
                </h3>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm">Atividades complementares</p>
                    <p className="text-xs text-muted-foreground">
                      Avalia os certificados de atividades complementares.
                    </p>
                  </div>
                  <Switch
                    checked={canManageComplementar}
                    onCheckedChange={setCanManageComplementar}
                    disabled={isSaving || status === "REJECTED"}
                    aria-label="Permissão de complementar"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm">Extensão</p>
                    <p className="text-xs text-muted-foreground">
                      Avalia projetos e certificados de extensão.
                    </p>
                  </div>
                  <Switch
                    checked={canManageExtensao}
                    onCheckedChange={setCanManageExtensao}
                    disabled={isSaving || status === "REJECTED"}
                    aria-label="Permissão de extensão"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm">Estágio</p>
                    <p className="text-xs text-muted-foreground">
                      Acompanha e assina os termos de estágio.
                    </p>
                  </div>
                  <Switch
                    checked={canManageEstagio}
                    onCheckedChange={setCanManageEstagio}
                    disabled={isSaving || status === "REJECTED"}
                    aria-label="Permissão de estágio"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm">Usuários</p>
                    <p className="text-xs text-muted-foreground">
                      Aprova acessos e define as permissões de outros usuários.
                    </p>
                  </div>
                  <Switch
                    checked={canManageUsers}
                    onCheckedChange={setCanManageUsers}
                    disabled={isSaving || status === "REJECTED"}
                    aria-label="Permissão de usuários"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm">Auditoria</p>
                    <p className="text-xs text-muted-foreground">
                      Consulta o histórico de quem fez o quê no sistema (somente leitura).
                    </p>
                  </div>
                  <Switch
                    checked={canViewAuditLog}
                    onCheckedChange={setCanViewAuditLog}
                    disabled={isSaving || status === "REJECTED"}
                    aria-label="Permissão de auditoria"
                  />
                </div>
              </div>
            ) : null}
          </div>
        )}

        {user ? <EntityHistory entityType="User" entityId={user.id} /> : null}

        <DialogFooter>
          <Button
            intent="secondary"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
          >
            Cancelar
          </Button>
          <Button
            intent="primary"
            onClick={handleSave}
            disabled={saveDisabled}
            className="gap-2"
          >
            {isSaving ? (
              <>
                <Spinner className="h-4 w-4" />
                Salvando…
              </>
            ) : (
              "Salvar alterações"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
