import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Input } from "@/components/ui/input";

const Marks = (props: React.ComponentProps<"input">) => {
  const [value, setValue] = useState("19");
  return <Input type="number" min="0" max="20" aria-label="Marks" value={value} onChange={(e) => setValue(e.target.value)} {...props} />;
};

it("steps a number input through onChange and stops at its limit", () => {
  const { container } = render(<Marks />);
  const input = screen.getByLabelText<HTMLInputElement>("Marks");
  const [up, down] = Array.from(container.querySelectorAll("button")) as [HTMLButtonElement, HTMLButtonElement];
  for (let i = 0; i < 3; i++) {
    fireEvent.pointerDown(up, { button: 0 });
    fireEvent.pointerUp(up);
  }
  expect(input.value).toBe("20");
  fireEvent.pointerDown(down, { button: 0 });
  fireEvent.pointerUp(down);
  expect(input.value).toBe("19");
});

it("shows no step buttons when the marks are locked", () => {
  const { container } = render(<Marks readOnly />);
  expect(container.querySelector("button")).toBeNull();
});
