// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { createFlashcard } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import { archiveWorkspace, createWorkspace } from "@/lib/db/workspaces";
import DashboardPage from "./page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/shell/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

it("counts the cards a session will offer and links to it", async () => {
  await createWorkspace({ id: "ws", name: "Physics", color: "#3946A8", initials: "P" });
  await createWorkspace({ id: "old", name: "Old", color: "#3946A8", initials: "O" });
  // 21 new cards are due, but only 20 new cards are allowed per day.
  for (let i = 0; i < 21; i++) await createFlashcard({ workspaceId: "ws", question: `Q${i}`, answer: "A", tags: [] });
  await createFlashcard({ workspaceId: "old", question: "Archived", answer: "A", tags: [] });
  await archiveWorkspace("old");
  render(<DashboardPage />);

  expect(await screen.findByRole("link", { name: "20 cards due" })).toHaveAttribute("href", "/today");
  expect(screen.getByRole("link", { name: "Start today · 20 cards" })).toBeInTheDocument();
  expect(screen.queryByText("22 cards due")).not.toBeInTheDocument();
});

it("says the workspaces are archived, not that there are none", async () => {
  await createWorkspace({ id: "old", name: "Old", color: "#3946A8", initials: "O" });
  await archiveWorkspace("old");
  render(<DashboardPage />);
  expect(await screen.findByRole("heading", { name: "All your workspaces are archived" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to the archive" })).toHaveAttribute("href", "/workspaces");
});

it("shows on each workspace card what a session will offer, reading the cards once", async () => {
  for (const id of ["a", "b"]) {
    await createWorkspace({ id, name: id, color: "#3946A8", initials: id });
    for (let i = 0; i < 21; i++) await createFlashcard({ workspaceId: id, question: `${id}${i}`, answer: "A", tags: [] });
  }
  const reads = vi.spyOn(db.flashcards, "bulkGet");
  render(<DashboardPage />);
  expect(await screen.findAllByRole("link", { name: "20 due" })).toHaveLength(2);
  // countReviewsForDay runs once per workspace for the whole page.
  expect(reads).toHaveBeenCalledTimes(2);
  reads.mockRestore();
});
