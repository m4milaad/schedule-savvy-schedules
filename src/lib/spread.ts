import gsap from "gsap";
import { isNativeApp } from "@/lib/native";

const dashboard = () => document.querySelector<HTMLElement>("main");

/** Down through plain wrappers that hold a single thing, to the row of blocks the page is made of. */
function blocks(main: HTMLElement) {
  let at: Element = main;
  const plain = (el: Element) => el.children.length === 1 && getComputedStyle(el).borderTopWidth === "0px";
  for (let i = 0; i < 8 && plain(at); i++) at = at.children[0]!;
  // One block alone (a loader or a single card) is built as a whole.
  return at.children.length > 1 && at.children.length <= 12 ? [...at.children] : [at];
}

/** The dashboard puts itself together: the menu slides in, then each panel is drawn as a line and opens downwards.
 * After the grey placeholders the menu is already where it belongs, so only the panels open. */
function build(main: HTMLElement, placeholders: boolean) {
  const menu = document.querySelector<HTMLElement>("nav[aria-label=Main]");
  const bar = main.parentElement?.querySelector(":scope > header");
  const parts = blocks(main);
  const line = gsap.timeline({ defaults: { ease: "power3.out" } });
  if (menu && !placeholders) {
    line.from(menu, { xPercent: -100, duration: 0.5, clearProps: "transform" }, 0)
      .from(menu.querySelectorAll("button"), { x: -18, opacity: 0, duration: 0.35, stagger: 0.025, clearProps: "transform,opacity" }, 0.12);
  }
  if (bar && !placeholders) line.from(bar, { y: -28, opacity: 0, duration: 0.45, clearProps: "transform,opacity" }, 0.05);
  parts.forEach((part, i) => {
    const at = 0.08 + i * 0.09;
    line.fromTo(part, { clipPath: "inset(0% 100% 98% 0%)" }, { clipPath: "inset(0% 0% 98% 0%)", duration: 0.3, ease: "power2.inOut" }, at)
      .to(part, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.5, clearProps: "clipPath" }, at + 0.3);
  });
}

/** The login page, copied as it looks now, to stand behind the spreading button while the real one goes away. */
function picture() {
  const page = document.querySelector(".auth-slider, .auth-app");
  const still = document.createElement("div");
  if (!page) return still;
  const copy = page.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  const typed = page.querySelectorAll("input");
  copy.querySelectorAll("input").forEach((el, i) => {
    el.type = "text";
    // The password is never copied, only its dots.
    el.value = typed[i]!.type === "password" ? "\u2022".repeat(typed[i]!.value.length) : typed[i]!.value;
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
  // The app's black button or the greens of the opening run ahead; the dashboard's own background closes the circle.
  const rings = [isNativeApp ? "#0a0a0b" : "#0f7a43", "#22c55e", "#bbf7d0", dark ? "#0a0a0a" : "#f2f4f7"].map((colour) => {
    const ring = document.createElement("div");
    ring.style.background = colour;
    return ring;
  });
  cover.append(still, ...rings);
  for (const layer of cover.children) Object.assign((layer as HTMLElement).style, { position: "absolute", left: "0", right: "0", height: "100%" });
  document.body.append(cover);

  // The plain colour never waits for data: grey placeholders show straight away, and the panels open when they can.
  const uncover = () => {
    const main = dashboard();
    if (main) {
      const page = main.closest(".bg-background");
      // A dashboard with its own background colour: blend into it, so nothing jumps when the cover goes.
      gsap.to(rings[3]!, {
        backgroundColor: page ? getComputedStyle(page).backgroundColor : undefined, duration: 0.05,
        onComplete: () => { build(main, false); cover.remove(); },
      });
      return;
    }
    gsap.to(cover, { opacity: 0, duration: 0.25, onComplete: () => cover.remove() });
    const watch = new MutationObserver(() => {
      const late = dashboard();
      if (late) { watch.disconnect(); build(late, true); }
    });
    watch.observe(document.getElementById("root")!, { childList: true, subtree: true });
    setTimeout(() => watch.disconnect(), 30_000);
  };
  const circle = (r: number) => `circle(${r}px at ${x}px ${y}px)`;
  gsap.fromTo(rings, { clipPath: circle(Math.min(from.width, from.height) / 2) },
    { clipPath: circle(far), duration: 0.7, ease: "sine.inOut", stagger: 0.08, onComplete: uncover });
}
