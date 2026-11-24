import * as React from "react";
import { Button as UIButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type DSButtonProps = React.ComponentProps<typeof UIButton> & {
  intent?: "primary" | "secondary" | "danger" | "tertiary";
};

export function Button({
  intent = "primary",
  className,
  ...props
}: DSButtonProps) {
  const intentStyles = {
    primary: "bg-primary text-primary-foreground hover:bg-primary/90",
    secondary:
      "bg-secondary text-secondary-foreground hover:bg-secondary/80",
    danger:
      "bg-destructive text-destructive-foreground hover:bg-destructive/90",
    tertiary:
      "border border-border bg-transparent text-foreground hover:bg-muted",
  };

  return (
    <UIButton className={cn(intentStyles[intent], className)} {...props} />
  );
}
