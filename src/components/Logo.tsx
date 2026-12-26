import { cn } from "@/lib/utils";

/** Acadex logo with text, or the text alone, in the colour that suits the light or dark theme. */
export const Logo = ({ kind, className }: { kind: "logo" | "text"; className?: string }) => (
  <>
    <img src={`./brand/acadex-${kind}-on-light.svg`} alt="Acadex" className={cn("dark:hidden", className)} />
    <img src={`./brand/acadex-${kind}-on-dark.svg`} alt="Acadex" className={cn("hidden dark:block", className)} />
  </>
);
