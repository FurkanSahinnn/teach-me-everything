// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import GlobalError from "./error";
import NotFound from "./not-found";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/shell/Brand", () => ({ Brand: () => null }));

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

it("uses the stored language and leaves through the router", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  localStorage.setItem("tme:prefs", JSON.stringify({ state: { locale: "en" } }));
  const reset = vi.fn();
  render(<GlobalError error={new Error("x")} reset={reset} />);
  expect(screen.getByRole("heading").textContent).toBe("Something went wrong");
  fireEvent.click(screen.getByRole("button", { name: "Back to dashboard" }));
  expect(push).toHaveBeenCalledWith("/dashboard");
  expect(reset).toHaveBeenCalled();
});

it("falls back to the browser language when nothing is stored", () => {
  vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
  render(<NotFound />);
  expect(screen.getByRole("heading").textContent).toBe("Page not found");
});

it("shows Turkish for a Turkish browser", () => {
  vi.spyOn(navigator, "language", "get").mockReturnValue("tr-TR");
  render(<NotFound />);
  expect(screen.getByRole("heading").textContent).toBe("Sayfa bulunamadı");
});
