import { afterEach, expect, it, vi } from "vitest";
import { djangoRequest } from "@/integrations/django/client";

afterEach(() => vi.unstubAllGlobals());

it.each([["45", 45], [null, 10]] as const)("handles gateway or API limits without retrying %s", async (header, seconds) => {
  const fetch = vi.fn().mockResolvedValue(new Response("", {
    status: 429, headers: header ? {"Retry-After": header} : {},
  }));
  vi.stubGlobal("fetch", fetch);
  await expect(djangoRequest("auth/csrf/")).rejects.toMatchObject({status: 429, retryAfter: seconds});
  expect(fetch).toHaveBeenCalledTimes(1);
});
