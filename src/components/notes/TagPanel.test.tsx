import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TagPanel } from "./TagPanel";

const locale = vi.hoisted(() => ({ value: "en" }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (tr: string, en: string) => (locale.value === "en" ? en : tr) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/lib/db/hooks", () => ({ useTagsByWorkspace: () => new Map([["science", 2], ["history", 1], ["art/music", 1]]) }));
afterEach(cleanup);

it("exposes the active tag as the selected tree item and follows filter changes", () => {
  const { rerender } = render(<TagPanel workspaceId="w" activeTag="science" />);
  expect(screen.getByRole("treeitem", { selected: true })).toHaveTextContent("science");
  rerender(<TagPanel workspaceId="w" activeTag="history" />);
  expect(screen.getByRole("treeitem", { selected: true })).toHaveTextContent("history");
  rerender(<TagPanel workspaceId="w" />);
  expect(screen.queryByRole("treeitem", { selected: true })).not.toBeInTheDocument();
});

it("names the branch toggle in the interface language", () => {
  locale.value = "tr";
  render(<TagPanel workspaceId="w" />);
  expect(screen.getByRole("button", { name: "Genişlet" })).toBeInTheDocument();
});
