import { AlertTriangle, Check, Info, Loader2, X } from "lucide-react"
import { Toaster as Sonner, toast } from "sonner"

/** A seat from the logo, in the colour of the news. */
const seat = (colour: string, icon: JSX.Element) => <span className={`toast-seat ${colour}`}>{icon}</span>
const size = "h-3 w-3 stroke-[3]"

/** Messages, in the same ink as the cookie question. On top, clear of the round buttons at the bottom. */
export const Toaster = () => (
  <Sonner
    position="top-center"
    closeButton
    gap={8}
    offset={{ top: "calc(env(safe-area-inset-top, 0px) + 16px)" }}
    mobileOffset={{ top: "calc(env(safe-area-inset-top, 0px) + 12px)", left: 12, right: 12 }}
    icons={{
      success: seat("bg-[#22c55e] text-[#0a0a0b]", <Check className={size} />),
      error: seat("bg-red-500 text-white", <X className={size} />),
      warning: seat("bg-amber-400 text-[#0a0a0b]", <AlertTriangle className={size} />),
      info: seat("bg-white text-[#0a0a0b]", <Info className={size} />),
      loading: seat("bg-white/15 text-white", <Loader2 className={`${size} animate-spin`} />),
      close: <X className="h-3.5 w-3.5" />,
    }}
    toastOptions={{
      unstyled: true,
      classNames: {
        toast: "flex w-full items-start gap-3 rounded-[14px] border border-white/15 bg-[#0a0a0b] py-3 pl-3.5 pr-10 text-white shadow-[0_12px_32px_rgb(0_0_0/0.24)] sm:w-[356px]",
        content: "min-w-0 flex-1",
        title: "text-sm font-medium leading-5",
        description: "mt-0.5 text-[13px] leading-5 text-white/65",
        icon: "mt-px shrink-0",
        closeButton: "!absolute !left-auto !right-2 !top-2.5 !flex !h-6 !w-6 !transform-none items-center justify-center !rounded-md !border-0 !bg-transparent !text-white/50 transition-colors hover:!bg-white/10 hover:!text-white",
        actionButton: "shrink-0 self-center rounded-full bg-white px-3 py-1.5 text-xs font-medium text-[#0a0a0b] hover:bg-white/85",
      },
    }}
  />
)

export { toast }
