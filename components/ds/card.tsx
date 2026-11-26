import * as React from "react"
import {
  Card as UICard,
  CardHeader,
  CardTitle,
  CardDescription,
  CardAction,
  CardContent,
  CardFooter,
} from "@/components/ui/card"

/**
 * Card do design system. O espaçamento vive só nas partes
 * (Header/Content/Footer: px-4 sm:px-6; card: py-4 sm:py-6, gap-4),
 * para não somar padding externo e interno.
 */
export function Card(props: React.ComponentProps<typeof UICard>) {
  return <UICard {...props} />
}

// Reexporta subcomponentes para manter API
Card.Header = CardHeader
Card.Title = CardTitle
Card.Description = CardDescription
Card.Action = CardAction
Card.Content = CardContent
Card.Footer = CardFooter
