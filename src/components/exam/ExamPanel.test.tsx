// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createFlashcard } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import { archiveWorkspace, createWorkspace } from "@/lib/db/workspaces";
import { ExamPanel } from "./ExamPanel";

vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

/** A local date `offset` days from today. */
function dateIn(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

beforeEach(async () => {
  localStorage.clear();
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

async function seed(id: string, name: string, offset: number | null, cards = 0): Promise<void> {
  await createWorkspace({ id, name, color: "#3946A8", initials: name.slice(0, 2), ...(offset === null ? {} : { examDate: dateIn(offset) }) });
  for (let i = 0; i < cards; i++) await createFlashcard({ workspaceId: id, question: `${name} ${i}`, answer: "A", tags: [] });
}

describe("ExamPanel", () => {
  it("lists workspaces with an exam ahead, nearest first, with today's targets", async () => {
    await seed("far", "Physics", 30, 2);
    await seed("near", "History", 5, 3);
    await seed("past", "Latin", -2, 1);
    await seed("none", "Art", null, 1);
    await seed("old", "Chemistry", 4, 1);
    await archiveWorkspace("old");
    render(<ExamPanel />);

    const rows = await screen.findAllByRole("listitem", { name: /History|Physics|Latin|Art|Chemistry/ });
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual(["History", "Physics"]);
    expect(within(rows[0]!).getByText("5 days left")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("3 new cards")).toBeInTheDocument();
    expect(within(rows[0]!).getByRole("link", { name: "See the plan" })).toHaveAttribute("href", "/w/near?plan=1");
    expect(screen.queryByText(/add an exam date/i)).not.toBeInTheDocument();
  });

  it("names weak topics with a direct quiz and ticks what is done today", async () => {
    await seed("a", "Physics", 2);
    const now = Date.now();
    await db.sources.put({ id: "s1", workspaceId: "a", type: "pdf", title: "Optics", ingestStatus: "ready", createdAt: now, updatedAt: now });
    await db.quizSessions.put({
      id: "q1", workspaceId: "a", sourceId: "s1", startedAt: now, finishedAt: now,
      items: [{ kind: "mcq", q: "Q", choices: ["a", "b", "c", "d"], correctIndex: 0 }],
      answers: [{ kind: "mcq", itemIndex: 0, selectedIndex: 1, correct: false, answeredAt: now }],
    });
    render(<ExamPanel />);

    expect(await screen.findByRole("link", { name: "Take a quiz: Optics" })).toHaveAttribute("href", "/w/a/quiz?source=s1");
    expect(screen.getByText("1 quiz").closest("[data-done]")).toHaveAttribute("data-done", "true");
  });

  it("points to the cards page when there are no cards yet", async () => {
    await seed("a", "Physics", 6);
    render(<ExamPanel />);
    expect(await screen.findByRole("link", { name: "Add cards" })).toHaveAttribute("href", "/w/a/cards");
  });

  it("explains the option once when nothing has a date, and stays dismissed", async () => {
    await seed("a", "Physics", null);
    const user = userEvent.setup();
    const view = render(<ExamPanel />);
    await user.click(await screen.findByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/add an exam date/i)).not.toBeInTheDocument();

    view.unmount();
    render(<ExamPanel />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(/add an exam date/i)).not.toBeInTheDocument();
  });

  it("is silent without any workspace", async () => {
    const { container } = render(<ExamPanel />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container).toBeEmptyDOMElement();
  });
});
