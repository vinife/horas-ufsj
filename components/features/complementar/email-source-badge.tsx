import { Mail } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type EmailSourceBadgeProps = {
  source?: "UPLOAD" | "EMAIL" | null;
  className?: string;
};

/** Marca o certificado que chegou por e-mail (importado pelo mail-worker). */
export function EmailSourceBadge({ source, className }: EmailSourceBadgeProps) {
  if (source !== "EMAIL") return null;

  return (
    <Badge
      variant="outline"
      className={cn("gap-1", className)}
      title="Certificado recebido por e-mail"
    >
      <Mail aria-hidden="true" />
      Via e-mail
    </Badge>
  );
}
