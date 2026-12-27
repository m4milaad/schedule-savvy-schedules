import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

const tones = {
  good: "bg-emerald-500",
  wait: "bg-amber-500",
  bad: "bg-red-500",
  info: "bg-blue-500",
  none: "bg-muted-foreground/50",
}

export type Tone = keyof typeof tones

/** A state such as Present or Pending: the words carry it, the dot only helps the eye. */
export function Status({ tone, className, children }: { tone: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap align-middle text-sm text-foreground", className)}>
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", tones[tone])} aria-hidden="true" />
      {children}
    </span>
  )
}
