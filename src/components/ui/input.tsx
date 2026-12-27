import * as React from "react"
import { ChevronDown, ChevronUp } from "lucide-react"

import { cn } from "@/lib/utils"

// Up and down buttons for the number input right before them. Keyboard and
// screen reader users already have the arrow keys, so these stay out of the tab order.
const NumberSteps = () => {
  const box = React.useRef<HTMLDivElement>(null)
  const timer = React.useRef<number>()
  const stop = () => window.clearTimeout(timer.current)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const step = (by: 1 | -1) => {
    const input = box.current?.previousElementSibling as HTMLInputElement | null
    if (!input) return
    const before = input.value
    if (by > 0) input.stepUp()
    else input.stepDown()
    if (input.value !== before) input.dispatchEvent(new Event("input", { bubbles: true }))
  }
  const start = (by: 1 | -1) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    ;(box.current?.previousElementSibling as HTMLInputElement | null)?.focus()
    stop()
    step(by)
    const repeat = () => {
      step(by)
      timer.current = window.setTimeout(repeat, 80)
    }
    timer.current = window.setTimeout(repeat, 450)
  }

  return (
    <div
      ref={box}
      aria-hidden="true"
      className="absolute inset-y-px right-px flex w-5 flex-col divide-y divide-border/50 overflow-hidden rounded-r-[5px] border-l border-border/50 [@media(pointer:coarse)]:hidden"
    >
      {([1, -1] as const).map((by) => (
        <button
          key={by}
          type="button"
          tabIndex={-1}
          onPointerDown={start(by)}
          onPointerUp={stop}
          onPointerLeave={stop}
          onPointerCancel={stop}
          className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-primary active:text-primary-foreground"
        >
          {by > 0 ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      ))}
    </div>
  )
}

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    const number = type === "number"
    const steps = number && !props.readOnly && !props.disabled
    const input = (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-md border border-border/50 bg-white/60 dark:bg-black/40 backdrop-blur-sm px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm transition-all duration-200 hover:border-ring/50 focus:border-ring",
          className,
          number && "m-0 h-full w-full [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
          steps && "pl-2 pr-6 [@media(pointer:coarse)]:px-2"
        )}
        ref={ref}
        {...props}
      />
    )
    if (!number) return input
    // The box takes the size and margin, so the buttons sit on the input's edge.
    return (
      <div className={cn("relative h-10 w-full", className, "border-0 bg-transparent p-0")}>
        {input}
        {steps && <NumberSteps />}
      </div>
    )
  }
)
Input.displayName = "Input"

export { Input }
