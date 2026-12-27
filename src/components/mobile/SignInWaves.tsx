import { useEffect, useRef } from "react";
import { blend, COLOURS, easeInOut, fill, SHAPES } from "./waves";

const BOX = { x: 0, y: 0, width: 1000, height: 1000 };
const draw = (svg: SVGSVGElement | null, edges: number[][]) =>
  svg?.querySelectorAll("path").forEach((path, i) => path.setAttribute("d", fill(edges[edges.length - 1 - i]!, BOX, -100)));

/** The waves at rest behind the sign-in title on a phone. They bend into a new shape when the form changes. */
export function SignInWaves({ shape }: { shape: keyof typeof SHAPES }) {
  const svg = useRef<SVGSVGElement>(null);
  const shown = useRef(SHAPES[shape]);

  useEffect(() => {
    const from = shown.current, to = SHAPES[shape];
    if (from === to) return;
    const time = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600;
    let start: number | undefined, frame = 0;
    const step = (now: number) => {
      start ??= now;
      const p = time ? Math.min(1, (now - start) / time) : 1;
      shown.current = p === 1 ? to : blend(from, to, easeInOut(p));
      draw(svg.current, shown.current);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [shape]);

  return (
    <svg ref={svg} aria-hidden viewBox="0 0 1000 1000" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
      {[...COLOURS].reverse().map((colour, i) => (
        <path key={colour} fill={colour} d={fill(shown.current[COLOURS.length - 1 - i]!, BOX, -100)} />
      ))}
    </svg>
  );
}
