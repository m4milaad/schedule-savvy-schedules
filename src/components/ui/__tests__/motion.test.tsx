import { render, waitFor } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { Count } from "../motion"

it("runs from the old number and lands exactly on the new one", async () => {
  const { container, rerender } = render(<Count value={10} />)
  expect(container.textContent).toBe("10")
  rerender(<Count value={39.5} />)
  expect(container.textContent).toBe("10")
  await waitFor(() => expect(container.textContent).toBe("39.5"), { timeout: 3000 })
})

it("does not move for people who asked for less motion", () => {
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList)
  const { container } = render(<Count value={82} from={0} suffix="%" />)
  expect(container.textContent).toBe("82%")
})
