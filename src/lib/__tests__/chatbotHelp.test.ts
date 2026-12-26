import { expect, it, vi } from "vitest";

const empty = { select: () => empty, order: () => empty, limit: async () => ({ data: [] }) };
vi.mock("@/integrations/django/client", () => ({ api: { from: () => empty }, djangoRequest: vi.fn() }));

import { fallbackGroundedSearch } from "@/lib/chatbot/retrieval";

it("answers app questions from the help texts, and admits when it has no answer", async () => {
  expect((await fallbackGroundedSearch("How do I apply for leave?")).answer).toContain("Use Leave on the student dashboard");
  expect((await fallbackGroundedSearch("I forgot my password")).answer).toContain("forgot password link");
  expect((await fallbackGroundedSearch("Who won the football match?")).mode).toBe("grounded_fallback");
});
