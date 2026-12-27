import { useEffect, useRef } from "react";
import { COLOURS, clamp, easeInOut, easeOut, fill, mix, sweep, SWEEP, type Box } from "./waves";

// The Acadex mark is a seating plan: thirteen white seats and one green one, which lands last.
const SEATS: [number, number][] = [
  [9.5, 0], [19, 0], [28.5, 0], [0, 9.5], [38, 9.5], [0, 19], [9.5, 19], [19, 19], [28.5, 19], [38, 19],
  [0, 28.5], [38, 28.5], [0, 38], [38, 38],
];
const NAME = "M61.5 43.5L73.7 14.5L85.9 43.5M65.5 34H81.9M110.57 26.43A10 10 0 1 0 110.57 40.57M139.17 33.5A10 10 0 1 1 119.17 33.5A10 10 0 1 1 139.17 33.5M139.17 23.5V43.5M168.57 33.5A10 10 0 1 1 148.57 33.5A10 10 0 1 1 168.57 33.5M168.57 13V43.5M178.17 33.5H197.97A10 10 0 1 0 193.97 41.5M205.77 23.5L222.37 43.5M222.37 23.5L205.77 43.5";
const LOGO = { width: 225.37, height: 46, mark: 46 };
const NAMED = 750, HELD = 1550; // ms: the name starts, the waves start
const LONGEST_WAIT = 4000; // ms: never keep people waiting for a slow server

/** Opens the app: the seats fly together, the name follows, and the waves sweep up to show the page. */
export const SplashScreen = ({ onComplete }: { onComplete: () => void }) => {
  const root = useRef<HTMLDivElement>(null);
  const done = useRef(onComplete);
  done.current = onComplete;

  useEffect(() => {
    const html = document.documentElement, box = root.current!;
    const finish = () => { delete html.dataset.opening; done.current(); };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { finish(); return; }

    const waves = [...box.querySelectorAll<SVGPathElement>("[data-wave]")];
    const seats = [...box.querySelectorAll<SVGRectElement>("rect[data-seat]")];
    const logo = box.querySelector<SVGGElement>("[data-logo]")!;
    const curtain = box.querySelector<SVGRectElement>("[data-curtain]")!;
    html.dataset.opening = "wait";
    let start: number | undefined, sweeping: number | undefined, frame = 0;
    let header: Box | null = null, target: DOMRect | undefined;

    const step = (now: number) => {
      start ??= now;
      const ms = now - start;
      const page = { x: 0, y: 0, width: box.clientWidth, height: box.clientHeight };

      seats.forEach((seat, i) => {
        const last = i === SEATS.length - 1;
        const [x, y] = SEATS[i]!;
        const p = easeOut((ms - (last ? 520 : 60 + i * 18)) / (last ? 260 : 420));
        // The left half comes from below and the right half from above.
        const side = x < 19 ? -1 : 1;
        seat.setAttribute("transform", last
          ? `translate(${x + 4} ${y + 4}) scale(${p}) translate(${-x - 4} ${-y - 4})`
          : `translate(${mix(side * 34, 0, p)} ${mix(side * -26, 0, p)})`);
        seat.setAttribute("opacity", String(clamp(p * 1.6)));
      });
      const named = easeInOut((ms - NAMED) / 450);
      curtain.setAttribute("width", String(60 + mix(LOGO.mark, LOGO.width + 6, named)));

      // Wait for the page: a saved sign-in is still being checked, or the dashboard is loading.
      if (sweeping === undefined && ms >= HELD && (ms > LONGEST_WAIT || !document.querySelector("[data-opening-wait]"))) {
        sweeping = now;
        html.dataset.opening = "sweep";
        const place = document.querySelector("[data-wave-header]")?.getBoundingClientRect();
        if (place?.height) {
          header = place;
          target = document.querySelector("[data-wave-logo]")?.getBoundingClientRect();
        }
      }
      const moved = sweeping === undefined ? 0 : now - sweeping;
      sweep(moved, page, header).forEach((edge, i) => waves[COLOURS.length - 1 - i]!.setAttribute("d", fill(edge, page, -2)));

      const scale = Math.min(1, (page.width * 0.62) / LOGO.width);
      const flown = target ? easeInOut(moved / (SWEEP * 0.75)) : 0;
      const size = mix(scale, target ? target.height / LOGO.height : scale, flown);
      const width = mix(LOGO.mark, LOGO.width, named) * scale;
      const x = mix((page.width - width) / 2, target?.x ?? 0, flown);
      const y = mix((page.height - LOGO.height * scale) / 2, target?.y ?? 0, flown);
      logo.setAttribute("transform", `translate(${x} ${y}) scale(${size})`);
      if (!target) logo.setAttribute("opacity", String(1 - clamp((moved - 150) / 250)));

      if (sweeping !== undefined && moved >= SWEEP) finish();
      else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); delete html.dataset.opening; };
  }, []);

  return (
    <div ref={root} role="status" aria-label="Opening Acadex" className="fixed inset-0 z-[200] overflow-hidden">
      <svg aria-hidden className="absolute inset-0 size-full">
        <clipPath id="opening-name"><rect data-curtain x="-60" y="-60" width={60 + LOGO.mark} height="170" /></clipPath>
        {[...COLOURS].reverse().map((colour) => <path key={colour} data-wave fill={colour} d="M0 0H9999V9999H0Z" />)}
        <g data-logo>
          {SEATS.map(([x, y], i) => (
            <rect key={i} data-seat x={x} y={y} width="8" height="8" rx="2" opacity="0" fill={i === SEATS.length - 1 ? "#22c55e" : "#fff"} />
          ))}
          <path d={NAME} clipPath="url(#opening-name)" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    </div>
  );
};
