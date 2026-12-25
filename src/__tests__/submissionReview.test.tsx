import { render, screen, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SubmissionList } from "@/components/teacher/SubmissionList";

vi.mock("@/components/FilePreview", () => ({ FilePreview: () => null }));
vi.mock("@/integrations/django/client", () => ({
  djangoRequest: async (path: string) => {
    const params = new URL(path, "https://test.invalid/").searchParams;
    const view = params.get("view");
    const page = Number(params.get("page"));
    return {
    page, pages: view === "submitted" ? 2 : 1,
    totals: {submitted: 51, ungraded: 1, missing: 1},
    data: page === 2 ? [{id: "3", name: "Last", enrollment: "D", marks: 1, maximum: 10}] : [
      {id: "1", name: "Graded", enrollment: "A", marks: 0, maximum: 10},
      {id: "2", name: "Waiting", enrollment: "B", marks: null, maximum: 10},
    ].filter(r => view === "submitted" || (view === "ungraded" && r.marks === null)),
    missing: [{name: "Absent", enrollment: "C"}],
  }; },
}));

it("keeps zero scores out of ungraded work and shows only the outstanding roster", async () => {
  render(<SubmissionList id="task" close={() => {}} />);
  expect(await screen.findByText("Graded")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name: /Ungraded/}));
  expect(screen.queryByText("Graded")).toBeNull();
  expect(await screen.findByText("Waiting")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name: /Not submitted/}));
  expect(await screen.findByText("Absent")).toBeTruthy();
  expect(screen.queryByText("Waiting")).toBeNull();
  expect(screen.queryByRole("button", {name: "Grade"})).toBeNull();
});

it("fetches the next page and returns to page one on filter changes", async () => {
  render(<SubmissionList id="task" close={() => {}} />);
  fireEvent.click(await screen.findByRole("button", {name: "Next"}));
  expect(await screen.findByText("Last")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name: /Ungraded/}));
  expect(await screen.findByText("Waiting")).toBeTruthy();
  expect(screen.queryByRole("navigation", {name: "Submission pages"})).toBeNull();
});
