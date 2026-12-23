// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createFlashcard } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import { archiveWorkspace, createWorkspace, getWorkspace, updateWorkspace } from "@/lib/db/workspaces";
import { ExamOverview } from "./ExamOverview";

let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

function dateIn(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

beforeEach(async () => {
  search = "";
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

const seed = (offset?: number) => createWorkspace({
  id: "a", name: "Physics", color: "#3946A8", initials: "PH",
  ...(offset === undefined ? {} : { examDate: dateIn(offset) }),
});

describe("ExamOverview", () => {
  it("offers to add a date and opens the workspace form", async () => {
    const workspace = await seed();
    const user = userEvent.setup();
    render(<ExamOverview workspace={workspace} />);
    await user.click(await screen.findByRole("button", { name: "Add exam date" }));
    expect(await screen.findByLabelText("Exam date (optional)")).toBeInTheDocument();
  });

  it("shows today's targets and the day-by-day list on request", async () => {
    const workspace = await seed(6);
    await createFlashcard({ workspaceId: "a", question: "Q", answer: "A", tags: [] });
    const user = userEvent.setup();
    render(<ExamOverview workspace={workspace} />);

    expect(await screen.findByText("6 days left")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Today’s targets" })).getByText("1 new card")).toBeInTheDocument();
    const details = screen.getByText("Day by day").closest("details")!;
    expect(details).not.toHaveAttribute("open");
    await user.click(screen.getByText("Day by day"));
    // Six days and the exam itself.
    expect(within(details).getAllByRole("listitem")).toHaveLength(7);
  });

  it("survives a plan that knows the new date before the page's own record does", async () => {
    const stale = await seed();
    await updateWorkspace("a", { examDate: dateIn(6) });
    render(<ExamOverview workspace={stale} />);
    expect(await screen.findByText("6 days left")).toBeInTheDocument();
  });

  it("opens the list when the plan was asked for", async () => {
    search = "plan=1";
    const workspace = await seed(6);
    render(<ExamOverview workspace={workspace} />);
    expect((await screen.findByText("Day by day")).closest("details")).toHaveAttribute("open");
  });

  it("offers to remove the date or archive once the exam has passed", async () => {
    const workspace = await seed(-3);
    const user = userEvent.setup();
    render(<ExamOverview workspace={workspace} />);
    expect(await screen.findByRole("button", { name: "Archive workspace" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove exam date" }));
    await waitFor(async () => expect((await getWorkspace("a"))?.examDate).toBeUndefined());
  });

  it("is absent on an archived workspace", async () => {
    await seed(6);
    await archiveWorkspace("a");
    const { container } = render(<ExamOverview workspace={(await getWorkspace("a"))!} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ExamOverview: review findings", () => {
  it("says how many days the list leaves out", async () => {
    const workspace = await seed(75);
    render(<ExamOverview workspace={workspace} />);
    expect(await screen.findByText("15 more days until the exam.")).toBeInTheDocument();
  });

  it("says that more cards than the limit are shown because of the exam", async () => {
    const workspace = await seed(1);
    for (let i = 0; i < 25; i++) await createFlashcard({ workspaceId: "a", question: `Q${i}`, answer: "A", tags: [] });
    render(<ExamOverview workspace={workspace} />);
    expect(await screen.findByText(/more new cards than your daily limit of 20 are shown today/i)).toBeInTheDocument();
  });

  it("never shows one workspace's plan for another", async () => {
    const first = await seed(6);
    const second = await createWorkspace({ id: "b", name: "History", color: "#3946A8", initials: "HI" });
    const view = render(<ExamOverview workspace={first} />);
    await screen.findByText("6 days left");
    view.rerender(<ExamOverview workspace={second} />);
    expect(screen.queryByText("6 days left")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change date" })).not.toBeInTheDocument();
  });
});
