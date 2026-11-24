import * as React from "react"
import {
  Card as UICard,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card"
import { cn } from "@/lib/utils"

type DSCardProps = React.ComponentProps<typeof UICard> & {
  padding?: "sm" | "md" | "lg"
}

export function Card({
  padding = "md",
  className,
  ...props
}: DSCardProps) {
  const paddingStyles = {
    sm: "p-4",
    // No mobile o padding horizontal fica só o interno (px-6 do Header/
    // Content); somar os dois deixava ~48px por lado em telas estreitas.
    md: "px-0 py-4 sm:p-6",
    lg: "p-8",
  }

  return (
    <UICard
      className={cn(
        "border-border shadow-sm",
        paddingStyles[padding],
        className
      )}
      {...props}
    />
  )
}

// Reexporta subcomponentes para manter API
Card.Header = CardHeader
Card.Title = CardTitle
Card.Description = CardDescription
Card.Content = CardContent
Card.Footer = CardFooter
