import { useRef, useState } from "react"
import { useGSAP } from "@gsap/react"
import gsap from "gsap"

import { calm } from "@/components/ui/motion"
import { cn } from "@/lib/utils"

gsap.registerPlugin(useGSAP)

const text = (pass: boolean | null) => (pass === null ? "Pending" : pass ? "Pass" : "Fail")

/** Pass or Fail in its own color. When it changes, only the letters that differ roll over: Pass and Fail share the "a". */
export function Verdict({ pass }: { pass: boolean | null }) {
  const word = text(pass)
  const [shown, setShown] = useState({ word, from: word })
  if (word !== shown.word) setShown({ word, from: shown.word })

  const root = useRef<HTMLSpanElement>(null)
  const byLetter = shown.word.length === shown.from.length
  const next = byLetter ? [...shown.word] : [shown.word]
  const old = byLetter ? [...shown.from] : [shown.from]

  useGSAP(() => {
    if (shown.word === shown.from || calm()) return
    const tl = gsap.timeline({ defaults: { duration: 0.45, ease: "power3.inOut" } })
    gsap.utils.toArray<HTMLElement>("[data-old]", root.current).forEach((gone, i) => {
      const slot = gone.parentElement!
      const arriving = slot.querySelector("[data-new]")
      const at = i * 0.06
      tl.fromTo(gone, { yPercent: 0, opacity: 1 }, { yPercent: -100 }, at)
        .fromTo(arriving, { yPercent: 100 }, { yPercent: 0 }, at)
        .from(slot, { width: gone.offsetWidth }, at)
    })
  }, { dependencies: [shown], scope: root, revertOnUpdate: true })

  return (
    <span
      ref={root}
      className={cn(
        "inline-flex align-middle text-sm font-semibold leading-5 transition-colors duration-500 motion-reduce:transition-none",
        pass === null ? "font-normal text-muted-foreground" : pass ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400",
      )}
    >
      <span className="sr-only">{word}</span>
      {next.map((letter, i) => (
        <span key={i} aria-hidden="true" className="relative inline-block overflow-hidden whitespace-nowrap">
          <span data-new className="inline-block">{letter}</span>
          {letter !== old[i] && <span data-old className="absolute left-0 top-0 opacity-0">{old[i]}</span>}
        </span>
      ))}
    </span>
  )
}
