// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import Auth from "./Auth";

const signIn = vi.hoisted(() => vi.fn());
const signUp = vi.hoisted(() => vi.fn());
const device = vi.hoisted(() => ({ app: false }));
vi.mock("@/lib/native", () => ({ get isNativeApp() { return device.app; } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ signIn, signUp, user: null, profile: null, loading: false }) }));
vi.mock("@/integrations/django/client", () => ({
  api: { from: () => ({ select: () => ({ order: async () => ({ data: [], error: null }) }) }) },
}));

const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
const send = (form = 0) => fireEvent.submit(document.querySelectorAll("form")[form]!);
const open = (app: boolean) => { device.app = app; render(<MemoryRouter><Auth /></MemoryRouter>); };

beforeEach(() => {
  vi.clearAllMocks();
  window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never;
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});

it("website: logs in from the old page, and refuses two different passwords on sign up", async () => {
  open(false);
  signIn.mockResolvedValueOnce({ error: { code: "mfa" } }).mockResolvedValue({ error: { status: 429, retryAfter: 42 } });
  type("signin-email", "sara@school.edu"); type("signin-password", "secret");
  send();
  await waitFor(() => expect(document.activeElement?.id).toBe("code"));
  expect(signIn).toHaveBeenLastCalledWith("sara@school.edu", "secret", undefined);
  type("code", "123456");
  send();
  await waitFor(() => expect(signIn).toHaveBeenLastCalledWith("sara@school.edu", "secret", "123456"));
  await waitFor(() => expect(screen.getByText("Wait 42s")).toBeTruthy());
  fireEvent.click(screen.getAllByText("Create an account")[0]!);
  type("signup-name", "Sara Paul"); type("enrollment-no", "CS-109");
  type("signup-password", "Long-enough-pass-1"); type("confirm-password", "Long-enough-pass-2");
  send(1);
  expect(signUp).not.toHaveBeenCalled();
  signUp.mockResolvedValue({ error: null });
  type("confirm-password", "Long-enough-pass-1");
  send(1);
  await waitFor(() => expect(signUp).toHaveBeenCalledOnce());
});

it("app: says what is missing, and logs in only when nothing is", async () => {
  open(true);
  send();
  expect(screen.getByText("Type your email.")).toBeTruthy();
  type("email", "sara@school.edu");
  send();
  expect(document.activeElement?.id).toBe("password");
  expect(signIn).not.toHaveBeenCalled();
  signIn.mockResolvedValueOnce({ error: { code: "mfa" } }).mockResolvedValue({ error: {} });
  type("password", "secret");
  send();
  await waitFor(() => expect(document.activeElement?.id).toBe("code"));
  type("code", "123456");
  send();
  await waitFor(() => expect(signIn).toHaveBeenLastCalledWith("sara@school.edu", "secret", "123456"));
});

it("app: does not create an account with a weak or mistyped password", async () => {
  open(true);
  fireEvent.click(screen.getByText("Create an account"));
  type("signup-name", "Sara Paul");
  type("email", "sara@school.edu");
  send();
  expect(screen.getByText("Type your enrollment number.")).toBeTruthy();
  type("enrollment-no", "CS-109");
  type("password", "short"); type("confirm-password", "short"); send();
  expect(screen.getByText("The password needs everything on the list.")).toBeTruthy();
  type("password", "Long-enough-pass-1"); send();
  expect(screen.getByText("The two passwords are not the same.")).toBeTruthy();
  expect(signUp).not.toHaveBeenCalled();
  signUp.mockResolvedValue({ error: null });
  type("confirm-password", "Long-enough-pass-1"); send();
  await waitFor(() => expect(signUp).toHaveBeenCalledWith("sara@school.edu", "Long-enough-pass-1", { full_name: "Sara Paul", user_type: "student", student_enrollment_no: "CS-109" }));
});
