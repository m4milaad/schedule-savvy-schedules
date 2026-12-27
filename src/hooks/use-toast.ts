import type { ReactNode } from "react"
import { toast as show } from "sonner"

interface Notice {
  title?: ReactNode
  description?: ReactNode
  /** destructive: something failed. info: news that is neither good nor bad. */
  variant?: "default" | "destructive" | "info"
  duration?: number
  action?: ReactNode
}

/** One short message at the top of the page. */
export function toast({ title, description, variant, duration, action }: Notice) {
  const say = variant === "destructive" ? show.error : variant === "info" ? show.info : show.success
  // The icon already says "Success" or "Error", so the useful sentence takes that place.
  const bare = !title || ((title === "Success" || title === "Error") && description)
  say(bare ? description : title, { description: bare ? undefined : description, duration, action })
}

const shared = { toast }
/** The same function every time, so it is safe in effect dependencies. */
export const useToast = () => shared
