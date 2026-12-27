// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { api, streamConnected } from "./client";

it("shares notification reads, stays quiet when connected and polls after a disconnect", async () => {
  vi.useFakeTimers();
  let rows: object[] = [];
  const query = vi.fn(() => ({ data: rows }));
  const source = { readyState: 1, close: vi.fn(), onmessage: (_: {data: string}) => {} };
  vi.stubGlobal("EventSource", class { constructor() { return source; } });
  vi.stubGlobal("fetch", async (url: string) => ({
    ok: true, status: 200,
    json: async () => url.endsWith("csrf/") ? {csrf:"test"} : query(),
  }));
  const insert = vi.fn();
  const first = api.channel().on("INSERT", insert).subscribe();
  const second = api.channel().on("INSERT", insert).subscribe();
  try {
    expect(streamConnected()).toBe(true);
    await vi.advanceTimersByTimeAsync(61000);
    expect(query).toHaveBeenCalledTimes(1);
    rows = [{ id: "new" }];
    source.onmessage({data:"refresh"});
    await vi.advanceTimersByTimeAsync(1);
    expect(query).toHaveBeenCalledTimes(2);
    expect(insert).toHaveBeenCalledTimes(2);
    first.close();
    expect(source.close).not.toHaveBeenCalled();
    source.readyState = 0;
    await vi.advanceTimersByTimeAsync(61000);
    expect(query.mock.calls.length).toBeGreaterThan(2);
  } finally {
    second.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
  expect(source.close).toHaveBeenCalledOnce();
});

it("asks for the authenticator code instead of signing in", async () => {
  vi.stubGlobal("fetch", async (url: string) => ({
    ok: true, status: 200,
    json: async () => url.endsWith("csrf/") ? { csrf: "test" } : url.endsWith("login/") ? { mfa: true } : {},
  }));
  try {
    const { data, error } = await api.auth.signInWithPassword({ email: "sara@school.edu", password: "x" });
    expect(data).toBeNull();
    expect(error?.code).toBe("mfa");
  } finally {
    vi.unstubAllGlobals();
  }
});
