import { describe, expect, it } from "vitest";
import { fill, SHAPES, sweep, SWEEP } from "./waves";

const page = { x: 0, y: 0, width: 400, height: 800 };
const header = { x: 0, y: 24, width: 400, height: 300 };

describe("opening waves", () => {
  it("start below the page, so the screen is one colour", () => {
    expect(Math.min(...sweep(0, page, header).flat())).toBeGreaterThan(1);
  });
  it("come to rest exactly on the sign-in header", () => {
    expect(sweep(SWEEP, page, header).map((edge) => fill(edge, page)))
      .toEqual(SHAPES.signin.map((edge) => fill(edge, header)));
  });
  it("leave the page completely when it has no header", () => {
    expect(Math.max(...sweep(SWEEP, page, null).flat())).toBeLessThan(0);
  });
  it.each(["signin", "signup"] as const)("never cross in the %s shape", (name) => {
    SHAPES[name].slice(1).forEach((edge, i) => edge.forEach((y, j) => expect(y).toBeGreaterThan(SHAPES[name][i]![j]!)));
  });
});
