import { Badge } from "@/components/ui/badge";
import { CircleDot, Check } from "lucide-react";
import { cn } from "@/lib/utils";

type StatusBadgeProps = {
  pending: boolean;
  compact?: boolean;
  count?: number;
};

export function StatusBadge({
  pending,
  compact = false,
  count,
}: StatusBadgeProps) {
  if (pending) {
    const pendingCount = typeof count === "number" && count > 0 ? count : 0;
    return (
      <Badge
        variant="pending"
        className={cn(
          "gap-1 tabular-nums",
          compact && "h-5 px-1.5 text-[11px]",
        )}
        title={`${pendingCount} arquivo${pendingCount === 1 ? "" : "s"} pendente${pendingCount === 1 ? "" : "s"}`}
      >
        <CircleDot className="size-3.5" />
        <span className="font-semibold">{pendingCount}</span>
      </Badge>
    );
  }

  return (
    <Badge
      variant="approved"
      className={cn(
        "size-5.5 justify-center p-0",
        compact && "size-5",
      )}
      title="Finalizado"
      aria-label="Finalizado"
    >
      <Check className="size-3.5" />
    </Badge>
  );
}
