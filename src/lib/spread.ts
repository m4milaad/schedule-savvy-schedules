import gsap from "gsap";

const LONGEST_WAIT = 6000; // ms: a slow page is shown as it is, never kept covered

const shell = () => {
  const main = document.querySelector<HTMLElement>("main");
  return main && !document.querySelector("[aria-busy=true]") ? main : null;
};

/** Down through plain wrappers that hold a single thing, to the row of blocks the page is made of. */
function blocks(main: HTMLElement) {
  let at: Element = main;
  const plain = (el: Element) => el.children.length === 1 && getComputedStyle(el).borderTopWidth === "0px";
  for (let i = 0; i < 8 && plain(at); i++) at = at.children[0]!;
  // One block alone (a loader or a single card) is built as a whole.
  return at.children.length > 1 && at.children.length <= 12 ? [...at.children] : [at];
}

/** The dashboard puts itself together: the menu slides in, then each panel is drawn as a line and opens downwards. */
function build(main: HTMLElement) {
  const menu = document.querySelector<HTMLElement>("nav[aria-label=Main]");
  const bar = main.parentElement?.querySelector(":scope > header");
  const parts = blocks(main);
  const line = gsap.timeline({ defaults: { ease: "power3.out" } });
  if (menu) {
    line.from(menu, { xPercent: -100, duration: 0.5, clearProps: "transform" }, 0)
      .from(menu.querySelectorAll("button"), { x: -18, opacity: 0, duration: 0.35, stagger: 0.025, clearProps: "transform,opacity" }, 0.12);
  }
  if (bar) line.from(bar, { y: -28, opacity: 0, duration: 0.45, clearProps: "transform,opacity" }, 0.05);
  parts.forEach((part, i) => {
    const at = 0.08 + i * 0.09;
    line.fromTo(part, { clipPath: "inset(0% 100% 98% 0%)" }, { clipPath: "inset(0% 0% 98% 0%)", duration: 0.3, ease: "power2.inOut" }, at)
      .to(part, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.5, clearProps: "clipPath" }, at + 0.3);
  });
}

/** The login page, copied as it looks now, to stand behind the spreading button while the real one goes away. */
function picture() {
  const page = document.querySelector(".auth-slider");
  const still = document.createElement("div");
  if (!page) return still;
  const copy = page.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  const typed = page.querySelectorAll("input");
  copy.querySelectorAll("input").forEach((el, i) => {
    el.type = "text";
    // The password is never copied, only its dots.
    el.value = typed[i]!.type === "password" ? "\u2022".repeat(typed[i]!.value.length) : typed[i]!.value;
    // The dashboard's own input style arrives while the copy is still on screen.
    for (const rule of ["background", "border", "border-radius", "box-shadow", "color"]) el.style.setProperty(rule, getComputedStyle(typed[i]!).getPropertyValue(rule), "important");
  });
  still.append(copy);
  still.style.isolation = "isolate"; // the page's own layers must stay below the circles
  still.style.top = `${page.getBoundingClientRect().top}px`;
  return still;
}

/** After a login: the button spreads over the whole screen, and the dashboard is built on top of it. */
export function spread(from: DOMRect) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const x = from.x + from.width / 2, y = from.y + from.height / 2;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const dark = document.documentElement.classList.contains("dark");
  const cover = document.createElement("div");
  cover.setAttribute("aria-hidden", "true");
  cover.setAttribute("inert", "");
  cover.dataset.still = "";
  cover.style.cssText = "position:fixed;inset:0;z-index:150;overflow:hidden";
  const still = picture();
  // The greens of the opening run ahead; the dashboard's own background closes the circle.
  const rings = ["#0f7a43", "#22c55e", "#bbf7d0", dark ? "#0a0a0a" : "#f2f4f7"].map((colour) => {
    const ring = document.createElement("div");
    ring.style.background = colour;
    return ring;
  });
  cover.append(still, ...rings);
  for (const layer of cover.children) Object.assign((layer as HTMLElement).style, { position: "absolute", left: "0", right: "0", height: "100%" });
  document.body.append(cover);

  const started = performance.now();
  const whenReady = () => {
    const main = shell();
    if (!main && performance.now() - started < LONGEST_WAIT) { requestAnimationFrame(whenReady); return; }
    const page = main?.closest(".bg-background");
    // A dashboard with its own background colour: blend into it, so nothing jumps when the cover goes.
    gsap.to(rings[3]!, {
      backgroundColor: page ? getComputedStyle(page).backgroundColor : undefined, duration: 0.05,
      onComplete: () => { if (main) build(main); cover.remove(); },
    });
  };
  const circle = (r: number) => `circle(${r}px at ${x}px ${y}px)`;
  gsap.fromTo(rings, { clipPath: circle(from.width / 2) },
    { clipPath: circle(far), duration: 0.7, ease: "sine.inOut", stagger: 0.08, onComplete: whenReady });
}
