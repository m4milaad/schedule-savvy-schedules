import { isNativeApp } from "@/lib/native";

// The shapes behind the opening and the sign-in header. Everything here is plain arithmetic.

/** Each wave ends on a line through five points, spread evenly from left to right. */
export type Edge = number[];
export interface Box { x: number; y: number; width: number; height: number }

/** From the top layer down. A layer fills everything above its edge, so later ones show below earlier ones.
 * The last one carries the title, and its edge is where the form starts. */
export const COLOURS = isNativeApp
  ? ["#0a0a0b", "#0b4a2a", "#0f7a43", "#22c55e", "#a7f3c5", "#0a0a0b"]
  : ["#0a0a0b", "#07351f", "#0f7a43", "#22c55e", "#bbf7d0", "#050d09"];
/** Heights as a part of the header: 0 is its top, 1 its bottom. */
export const SHAPES: Record<"signin" | "signup", Edge[]> = isNativeApp ? {
  signin: [
    [0.23, 0.31, 0.22, 0.07, 0.02],
    [0.34, 0.41, 0.33, 0.17, 0.1],
    [0.42, 0.49, 0.43, 0.29, 0.21],
    [0.47, 0.54, 0.51, 0.39, 0.31],
    [0.49, 0.56, 0.55, 0.45, 0.37],
    [0.96, 1, 0.97, 0.91, 0.88],
  ],
  signup: [
    [-0.15, -0.15, -0.12, 0.02, 0.24],
    [-0.14, -0.12, -0.04, 0.17, 0.44],
    [-0.13, -0.09, 0.05, 0.31, 0.62],
    [-0.12, -0.06, 0.12, 0.42, 0.75],
    [-0.11, -0.04, 0.16, 0.48, 0.82],
    [0.93, 0.9, 0.9, 0.94, 1],
  ],
} : {
  signin: [
    [0.22, 0.28, 0.25, 0.1, -0.06],
    [0.31, 0.39, 0.38, 0.23, 0.05],
    [0.4, 0.49, 0.51, 0.38, 0.18],
    [0.47, 0.56, 0.6, 0.5, 0.31],
    [0.51, 0.6, 0.65, 0.56, 0.38],
    [0.98, 0.93, 0.92, 0.97, 0.99],
  ],
  signup: [
    [0.12, 0.17, 0.22, 0.3, 0.42],
    [0.16, 0.22, 0.3, 0.41, 0.55],
    [0.2, 0.28, 0.38, 0.52, 0.67],
    [0.24, 0.34, 0.46, 0.61, 0.77],
    [0.26, 0.37, 0.5, 0.66, 0.82],
    [0.93, 0.97, 0.99, 0.96, 0.92],
  ],
};

export const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const easeOut = (n: number) => 1 - (1 - clamp(n)) ** 3;
export const easeInOut = (n: number) => {
  const p = clamp(n);
  return p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2;
};
export const mix = (a: number, b: number, p: number) => a + (b - a) * p;
export const blend = (from: Edge[], to: Edge[], p: number): Edge[] =>
  from.map((edge, i) => edge.map((y, j) => mix(y, to[i]?.[j] ?? y, p)));

/** An SVG path that fills from the top of the page down to a smooth line through the points. */
export function fill(edge: Edge, box: Box, top = 0): string {
  const at = (i: number) => {
    const n = Math.min(edge.length - 1, Math.max(0, i));
    return [box.x + (box.width * n) / (edge.length - 1), box.y + (edge[n] ?? 0) * box.height] as const;
  };
  const f = (n: number) => n.toFixed(1);
  let path = `M${f(box.x)} ${f(top)}L${at(0).map(f).join(" ")}`;
  for (let i = 0; i < edge.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    path += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ` +
      `${f(c[0] - (d[0] - b[0]) / 6)} ${f(c[1] - (d[1] - b[1]) / 6)} ${c.map(f).join(" ")}`;
  }
  return `${path}L${f(box.x + box.width)} ${f(top)}Z`;
}

export const SWEEP = 1100; // ms

/**
 * The waves on their way up the page, `ms` after they started. The left side leads and each wave follows the one before.
 * They come to rest in `header`, or leave over the top when the page has none.
 */
export function sweep(ms: number, page: Box, header: Box | null): Edge[] {
  return SHAPES.signin.map((edge, layer) => edge.map((rest, point) => {
    const p = easeInOut((ms - layer * 45 - point * 45) / (SWEEP - (COLOURS.length - 1) * 45 - 4 * 45));
    const end = header ? (header.y + rest * header.height) / page.height : -0.1;
    return mix(1.12 + layer * 0.04, end, p);
  }));
}
