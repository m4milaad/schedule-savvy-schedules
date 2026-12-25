import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export function HoldActivation({
  active,
  toggle,
}: {
  active: boolean;
  toggle: () => Promise<void>;
}) {
  const timer = useRef<number>();
  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = active ? "Deactivate" : "Activate";
  function cancel() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  }
  function begin() {
    if (busy || timer.current !== undefined) return;
    setHolding(true);
    timer.current = window.setTimeout(async () => {
      cancel();
      setBusy(true);
      try {
        await toggle();
      } finally {
        setBusy(false);
      }
    }, 900);
  }
  useEffect(() => {
    window.addEventListener("blur", cancel);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("blur", cancel);
    };
  }, []);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={busy}
      title={"Hold to " + label.toLowerCase()}
      aria-label={"Hold to " + label.toLowerCase()}
      className="relative overflow-hidden select-none touch-manipulation"
      onPointerDown={(e) => {
        if (e.button === 0) begin();
      }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onBlur={cancel}
      onKeyDown={(e) => {
        if ([" ", "Enter"].includes(e.key)) {
          e.preventDefault();
          if (!e.repeat) begin();
        }
      }}
      onKeyUp={cancel}
    >
      <span
        aria-hidden
        className={
          "absolute inset-0 origin-left motion-reduce:transition-none " +
          (active ? "bg-destructive/20 " : "bg-green-500/25 ") +
          (holding
            ? "scale-x-100 transition-transform duration-[900ms] ease-linear"
            : "scale-x-0")
        }
      />
      <span className="relative">
        {holding ? "Hold…" : active ? "Activated" : "Deactivated"}
      </span>
    </Button>
  );
}
