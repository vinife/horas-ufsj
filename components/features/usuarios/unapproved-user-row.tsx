"use client";

import { Check, X } from "lucide-react";
import { Button } from "@/components/ds/button";
import { ManagedAccessStatus, ManagedRole, ManagedUser } from "@/lib/types/users";

type UnapprovedUserRowProps = {
  user: ManagedUser;
  actionInFlightUserId: string | null;
  onChangeStatus: (
    userId: string,
    status: ManagedAccessStatus,
    role: ManagedRole,
  ) => void;
};

export function UnapprovedUserRow({
  user,
  actionInFlightUserId,
  onChangeStatus,
}: UnapprovedUserRowProps) {
  return (
    <div className="flex items-center gap-1.5">
      <Button
        type="button"
        intent="secondary"
        size="icon-sm"
        className="rounded-md border border-status-approved/30 bg-status-approved/10 text-status-approved-text hover:bg-status-approved/20 hover:text-status-approved-text"
        disabled={actionInFlightUserId === user.id}
        aria-label="Aprovar solicitação"
        onClick={(event) => {
          event.stopPropagation();
          onChangeStatus(user.id, "APPROVED", user.role);
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <Check className="h-4 w-4" />
      </Button>

      <Button
        type="button"
        intent="secondary"
        size="icon-sm"
        className="rounded-md border border-status-denied/30 bg-status-denied/10 text-status-denied-text hover:bg-status-denied/20 hover:text-status-denied-text"
        disabled={actionInFlightUserId === user.id}
        aria-label="Negar solicitação"
        onClick={(event) => {
          event.stopPropagation();
          onChangeStatus(user.id, "REJECTED", user.role);
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
