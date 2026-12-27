import { render } from "@testing-library/react"
import { expect, it } from "vitest"
import { Verdict } from "../verdict"

it("rolls only the letters that change and always reads as one word", () => {
  const { container, rerender } = render(<Verdict pass />)
  const spoken = () => container.querySelector(".sr-only")!.textContent
  const leaving = () => [...container.querySelectorAll("[data-old]")].map(e => e.textContent).join("")

  expect([spoken(), leaving()]).toEqual(["Pass", ""])
  rerender(<Verdict pass={false} />)
  expect([spoken(), leaving()]).toEqual(["Fail", "Pss"])
  rerender(<Verdict pass={null} />)
  expect([spoken(), leaving()]).toEqual(["Pending", "Fail"])
})
