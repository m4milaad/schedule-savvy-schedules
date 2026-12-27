// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import Auth from "./Auth";

const signIn = vi.hoisted(() => vi.fn());
const signUp = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ signIn, signUp, user: null, profile: null, loading: false }) }));
vi.mock("@/integrations/django/client", () => ({
  api: { from: () => ({ select: () => ({ order: async () => ({ data: [], error: null }) }) }) },
}));

const form = (n: number) => document.querySelectorAll("form")[n]!;
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
const question = (n: number) => form(n).querySelector(".auth-step:not([hidden]) h1")!.textContent;

beforeEach(() => {
  vi.clearAllMocks();
  window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never;
  render(<MemoryRouter><Auth /></MemoryRouter>);
});

it("asks for the email, then the password, and only then logs in", async () => {
  fireEvent.submit(form(0));
  expect(question(0)).toBe("Who are you?");
  expect(screen.getByText("Type your email first.")).toBeTruthy();
  type("signin-email", "sara@school.edu");
  fireEvent.submit(form(0));
  expect(question(0)).toBe("Prove it.");
  fireEvent.submit(form(0));
  expect(signIn).not.toHaveBeenCalled();
  signIn.mockResolvedValueOnce({ error: { code: "mfa" } }).mockResolvedValue({ error: {} });
  type("signin-password", "secret");
  fireEvent.submit(form(0));
  await waitFor(() => expect(question(0)).toBe("Your code?"));
  expect(signIn).toHaveBeenLastCalledWith("sara@school.edu", "secret", undefined);
  type("signin-code", "123456");
  fireEvent.submit(form(0));
  await waitFor(() => expect(signIn).toHaveBeenLastCalledWith("sara@school.edu", "secret", "123456"));
});

it("does not create an account with a weak or mistyped password", async () => {
  type("signup-name", "Sara Paul"); fireEvent.submit(form(1));
  type("signup-email", "sara@school.edu"); fireEvent.submit(form(1));
  fireEvent.submit(form(1));
  type("enrollment-no", "CS-109"); fireEvent.submit(form(1));
  expect(question(1)).toBe("Lock it.");
  type("signup-password", "short"); type("confirm-password", "short"); fireEvent.submit(form(1));
  type("signup-password", "Long-enough-pass-1"); fireEvent.submit(form(1));
  expect(screen.getByText("The two passwords are not the same.")).toBeTruthy();
  expect(signUp).not.toHaveBeenCalled();
});
