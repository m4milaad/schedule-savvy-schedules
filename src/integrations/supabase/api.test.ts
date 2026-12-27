import { beforeEach, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("./client", () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));
import { serverRequest, storedFile } from "./api";

beforeEach(() => rpc.mockReset());

it("sends each request to its own function", async () => {
  rpc.mockResolvedValue({ data: [{ id: "r1" }], error: null });
  expect(await serverRequest("portal/award-rolls/?id=r1")).toEqual({ rolls: [{ id: "r1" }], roll: { id: "r1" } });
  expect(rpc).toHaveBeenLastCalledWith("hod_award_rolls", { p_id: "r1" });
  await serverRequest("portal/award-rolls/", { operation: "return", id: "r1", revision: 2, feedback: "Check" });
  expect(rpc).toHaveBeenLastCalledWith("review_award_roll", { p_id: "r1", p_revision: 2, p_approve: false, p_feedback: "Check" });
  await serverRequest("portal/mark-queries/", { id: "q1", reply: "Fine" });
  expect(rpc).toHaveBeenLastCalledWith("answer_mark_question", { p_id: "q1", p_reply: "Fine" });
  await serverRequest("portal/submissions/?assignment=a1&view=missing&page=3");
  expect(rpc).toHaveBeenLastCalledWith("submission_list", { p_assignment: "a1", p_view: "missing", p_page: 3 });
  await expect(serverRequest("portal/nothing/")).rejects.toThrow("Unknown request");
});

it("passes on why a request was refused", async () => {
  rpc.mockResolvedValue({ data: null, error: { message: "The submission changed.", code: "PT409" } });
  await expect(serverRequest("portal/grade/", { id: "s1" })).rejects.toMatchObject({ message: "The submission changed.", status: 409 });
});

it("tells our own files from outside links", () => {
  expect(storedFile("https://x.supabase.co/storage/v1/object/public/assignments/u1/1-my%20work.pdf?v=2")).toEqual({ bucket: "assignments", path: "u1/1-my work.pdf" });
  expect(storedFile("https://example.com/notes.pdf")).toBeNull();
});
