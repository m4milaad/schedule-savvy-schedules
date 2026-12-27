import { expect, it } from "vitest";
import { pointAverage } from "./grades";

it("weights grade points by credits", () => {
  expect(pointAverage([{ total: 92, credits: 4 }, { total: 55, credits: 2 }])).toBeCloseTo((40 + 12) / 6);
  expect(pointAverage([{ total: 49, credits: 3 }])).toBe(0);
});
it("gives nothing when a mark or a credit is missing", () => {
  expect(pointAverage([])).toBeNull();
  expect(pointAverage([{ total: 80, credits: 4 }, { total: null, credits: 4 }])).toBeNull();
  expect(pointAverage([{ total: 80, credits: null }])).toBeNull();
});
