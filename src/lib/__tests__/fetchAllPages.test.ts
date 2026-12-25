import { describe, expect, it } from "vitest";
import { fetchAllPages } from "../fetchAllPages";

const table = Array.from({ length: 12000 }, (_, i) => i);

describe("fetchAllPages", () => {
  it("loads past the row limits of both backends", async () => {
    const rows = await fetchAllPages((from, to) => Promise.resolve({ data: table.slice(from, to + 1), error: null }));
    expect(rows).toEqual(table);
  });

  it("fails when a later page fails", async () => {
    await expect(fetchAllPages((from, to) => Promise.resolve(
      from ? { data: null, error: new Error("offline") } : { data: table.slice(from, to + 1), error: null },
    ))).rejects.toThrow("offline");
  });
});
