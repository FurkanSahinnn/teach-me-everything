// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createFlashcard } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import { archiveWorkspace, createWorkspace } from "@/lib/db/workspaces";
import { TodayReview } from "./TodayReview";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

async function seed(id: string, name: string, questions: string[]) {
  await createWorkspace({ id, name, color: "#3946A8", initials: name.slice(0, 2) });
  for (const question of questions) await createFlashcard({ workspaceId: id, question, answer: "A", tags: [] });
}

async function answer(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /Show answer/ }));
  await user.click(screen.getByRole("button", { name: /^Good/ }));
}

it("runs one session over all workspaces, names each card's workspace and does not repeat cards", async () => {
  await seed("a", "Physics", ["Physics card"]);
  await seed("b", "History", ["History card"]);
  await seed("z", "Old", ["Archived card"]);
  await archiveWorkspace("z");
  const user = userEvent.setup();
  render(<TodayReview />);

  await user.click(await screen.findByRole("button", { name: "Start today" }));
  const seen: string[] = [];
  for (const position of ["1 / 2", "2 / 2"]) {
    await waitFor(() => expect(screen.getByText(position)).toBeInTheDocument());
    const workspace = within(screen.getByTestId("card-workspace")).getByRole("link").textContent!;
    seen.push(workspace);
    expect(screen.getByText(`${workspace} card`)).toBeInTheDocument();
    await answer(user);
  }

  expect(seen.sort()).toEqual(["History", "Physics"]);
  expect(await screen.findByRole("heading", { name: "Session complete" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/dashboard");
  await user.click(screen.getByRole("button", { name: "Back to today" }));
  expect(await screen.findByRole("heading", { name: "All done for today" })).toBeInTheDocument();
});

it("lists what waits per workspace and can study just one", async () => {
  await seed("a", "Physics", ["Physics card"]);
  await seed("b", "History", ["History one", "History two"]);
  const user = userEvent.setup();
  render(<TodayReview />);

  const row = (await screen.findByText("History")).closest("li")!;
  expect(within(row).getByText("0 due · 2 new")).toBeInTheDocument();
  await user.click(within(row).getByRole("button", { name: "Study only History" }));

  expect(screen.getByText("1 / 2")).toBeInTheDocument();
  expect(screen.getByText(/^History (one|two)$/)).toBeInTheDocument();
});

it("offers to add a workspace when there is none", async () => {
  render(<TodayReview />);
  expect(await screen.findByRole("link", { name: "Create a workspace" })).toHaveAttribute("href", "/dashboard?new=workspace");
});

it("points to a workspace's cards when there are no cards yet", async () => {
  await seed("a", "Physics", []);
  render(<TodayReview />);
  expect(await screen.findByRole("link", { name: "Add cards" })).toHaveAttribute("href", "/w/a/cards");
});

it("moves focus to the session heading and reads only the queued cards while it runs", async () => {
  await seed("a", "Physics", ["One", "Two"]);
  const user = userEvent.setup();
  render(<TodayReview />);
  await user.click(await screen.findByRole("button", { name: "Start today" }));
  expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();

  const wholeTable = vi.spyOn(db.flashcards, "toArray");
  await answer(user);
  await waitFor(() => expect(screen.getByText("2 / 2")).toBeInTheDocument());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(wholeTable).not.toHaveBeenCalled();
  wholeTable.mockRestore();
});

it("puts extra panels after the page heading", async () => {
  await seed("a", "Physics", ["One"]);
  render(<TodayReview><h2>Panel</h2></TodayReview>);
  const headings = await screen.findAllByRole("heading");
  expect(headings.map((heading) => heading.textContent)).toEqual(["Today", "Panel"]);
});

it("points to the archive when every workspace is archived", async () => {
  await seed("a", "Physics", ["One"]);
  await archiveWorkspace("a");
  render(<TodayReview />);
  expect(await screen.findByRole("heading", { name: "All your workspaces are archived" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to the archive" })).toHaveAttribute("href", "/workspaces");
});
