import { useEffect, useRef, type RefObject } from "react"
import { useGSAP } from "@gsap/react"
import gsap from "gsap"

gsap.registerPlugin(useGSAP)

/** True when the person has asked their device for less movement. */
export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

/** A number that runs to its new value. Give `from` to also run when it first appears. */
export function Count({ value, from = value, suffix = "" }: { value: number; from?: number; suffix?: string }) {
  const el = useRef<HTMLSpanElement>(null)
  const shown = useRef(from)
  const running = useRef<gsap.core.Tween>()

  useGSAP(() => {
    running.current?.kill()
    const write = (n: number) => {
      shown.current = n
      el.current!.textContent = n.toLocaleString("en-IN") + suffix
    }
    if (shown.current === value || calm()) return write(value)
    const at = { n: shown.current }
    write(at.n)
    running.current = gsap.to(at, {
      n: value, duration: 0.6, ease: "power2.out",
      onUpdate: () => write(Math.round(at.n)),
      onComplete: () => write(value),
    })
  }, [value, suffix])

  return <span ref={el}>{value.toLocaleString("en-IN") + suffix}</span>
}

/** Moves the [data-thumb] inside `box` onto the element marked [data-on]. */
function placeThumb(box: HTMLElement | null, slide: boolean, delay = 0) {
  const thumb = box?.querySelector<HTMLElement>("[data-thumb]")
  if (!box || !thumb) return
  const on = box.querySelector<HTMLElement>("[data-on]")
  if (!on) return void gsap.set(thumb, { autoAlpha: 0, overwrite: true })
  const to = { x: on.offsetLeft, y: on.offsetTop, width: on.offsetWidth, height: on.offsetHeight, autoAlpha: 1, overwrite: true }
  // Coming from nowhere it just appears; there is no old place to slide from.
  if (slide && !calm() && Number(gsap.getProperty(thumb, "opacity")) > 0) gsap.to(thumb, { ...to, delay, duration: 0.35, ease: "power3.out" })
  else gsap.set(thumb, to)
}

/** Slides the thumb when `choice` changes. `box` must be positioned and hold the thumb, hidden to start with. */
export function useSlidingThumb(box: RefObject<HTMLElement>, choice: unknown, delay = 0) {
  useGSAP(() => placeThumb(box.current, true, delay), [choice])
  useEffect(() => {
    // A new size (a phone turned, a font loaded) moves the buttons, so the thumb follows at once.
    let first = true
    const watch = new ResizeObserver(() => { if (!first) placeThumb(box.current, false); first = false })
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [box])
}

/** Drops the matching parts of `box` into place, one after the other, each time `when` or `also` changes, while `when` is set. */
export function useArrival(box: RefObject<HTMLElement>, parts: string, when: unknown, also?: unknown) {
  useGSAP(() => {
    const items = when && !calm() ? gsap.utils.toArray<HTMLElement>(box.current?.querySelectorAll(parts) ?? []) : []
    if (!items.length) return
    gsap.from(items, {
      opacity: 0, y: -14, duration: 0.4, ease: "power3.out", stagger: { amount: Math.min(0.6, items.length * 0.05) },
      clearProps: "transform,opacity", overwrite: true,
    })
  }, [when, also])
}
