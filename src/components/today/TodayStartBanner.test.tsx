// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TodayStartBanner } from "./TodayStartBanner";

vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

afterEach(cleanup);

it("links to the review with the number of cards it will offer", () => {
  render(<TodayStartBanner count={12} />);
  expect(screen.getByRole("link", { name: "Start today · 12 cards" })).toHaveAttribute("href", "/today");
});

it("shows a friendly line and no dead button when nothing waits", () => {
  render(<TodayStartBanner count={0} />);
  expect(screen.getByText(/Nothing to review/)).toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("says the daily limit was reached instead of claiming nothing waits", () => {
  render(<TodayStartBanner count={0} limited={7} />);
  expect(screen.getByText(/reached today.s study limit/i)).toBeInTheDocument();
  expect(screen.queryByText(/Nothing to review/)).not.toBeInTheDocument();
});
