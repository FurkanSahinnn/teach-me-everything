// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "@/lib/db/schema";
import { createSource } from "@/lib/db/sources";
import {
  createCurriculum,
  createDraftLessonNoteForItem,
  listCurriculumItems,
  updateLessonNote,
} from "@/lib/db/study";
import { createWorkspace } from "@/lib/db/workspaces";
import type { CurriculumStatus } from "@/lib/study/types";
import { StudyPlanView } from "./StudyPlanView";

const nav = vi.hoisted(() => ({ push: vi.fn(), search: new URLSearchParams() }));
const stable = vi.hoisted(() => ({ toast: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push }),
  useSearchParams: () => nav.search,
}));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: stable.toast }) }));
vi.mock("./GenerateCurriculumModal", () => ({
  GenerateCurriculumModal: ({ open }: { open: boolean }) => (open ? <p>generator open</p> : null),
}));

let ws = "";

async function addReadySource() {
  const source = await createSource({ workspaceId: ws, type: "pdf", title: "waves.pdf" });
  await db.sources.update(source.id, { ingestStatus: "ready" });
  return source.id;
}

async function addPlan(title: string, status: CurriculumStatus = "active", names = ["One", "Two", "Three"]) {
  return createCurriculum({
    workspaceId: ws,
    title,
    sourceIds: [],
    status,
    items: names.map((name) => ({
      title: name,
      objective: `Learn ${name}.`,
      sourceRefs: [{ sourceId: "src" }],
      prerequisites: [],
      estimatedMinutes: 20,
    })),
  });
}

const lessons = () => screen.getAllByRole("listitem");

beforeEach(async () => {
  await db.delete();
  await db.open();
  nav.push.mockReset();
  nav.search = new URLSearchParams();
  stable.toast.mockReset();
  ws = (await createWorkspace({ name: "Physics", color: "#000", initials: "P" })).id;
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

function renderView() {
  render(<StudyPlanView workspaceId={ws} workspace={{ name: "Physics" }} />);
  return userEvent.setup();
}

describe("StudyPlanView without a plan", () => {
  it("explains the plan and opens the generator", async () => {
    await addReadySource();
    const user = renderView();
    expect(await screen.findByText(/a roadmap shows the steps towards a goal/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create a study plan" }));
    expect(screen.getByText("generator open")).toBeInTheDocument();
  });

  it("asks for a source first when none is ready", async () => {
    renderView();
    const link = await screen.findByRole("link", { name: "Add a source" });
    expect(link).toHaveAttribute("href", `/w/${ws}`);
    expect(screen.queryByRole("button", { name: "Create a study plan" })).toBeNull();
  });
});

describe("StudyPlanView with a plan", () => {
  it("opens the next lesson as the main action", async () => {
    const { items } = await addPlan("Waves");
    const user = renderView();
    await user.click(await screen.findByRole("button", { name: "Next lesson: One" }));

    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    const [note] = await db.lessonNotes.toArray();
    expect(note?.curriculumItemId).toBe(items[0]!.id);
    expect(nav.push).toHaveBeenCalledWith(`/w/${ws}/study/${note?.id}`);
    expect(await screen.findByText("In progress")).toBeInTheDocument();
  });

  it("marks a lesson done and undoes it", async () => {
    await addPlan("Waves");
    const user = renderView();
    await user.click(await screen.findByRole("button", { name: "Mark “One” as done" }));
    expect(await screen.findByText("1 of 3 lessons done")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "33");
    await user.click(screen.getByRole("button", { name: "Mark “One” as not done" }));
    expect(await screen.findByText("0 of 3 lessons done")).toBeInTheDocument();
  });

  it("switches between plans and starts on the one in the address", async () => {
    const older = await addPlan("Older", "active", ["Old lesson"]);
    await new Promise((resolve) => setTimeout(resolve, 2));
    await addPlan("Newer", "active", ["New lesson"]);
    nav.search = new URLSearchParams({ plan: older.curriculum.id });
    const user = renderView();
    expect(await screen.findByText("Old lesson")).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Study plan" }), "Newer");
    expect(await screen.findByText("New lesson")).toBeInTheDocument();
  });
});

describe("StudyPlanView with a draft", () => {
  it("renames, reorders, removes and accepts", async () => {
    const { curriculum } = await addPlan("Waves", "draft");
    const user = renderView();

    const name = await screen.findByRole("textbox", { name: "Name of lesson 1" });
    await user.clear(name);
    await user.type(name, "First{Enter}");
    // Enter saves and stays in the field, so the keyboard position is not lost.
    await waitFor(async () => expect((await listCurriculumItems(curriculum.id))[0]?.title).toBe("First"));
    await screen.findByRole("button", { name: "Move “First” down" });
    expect(screen.getByRole("textbox", { name: "Name of lesson 1" })).toHaveFocus();
    await user.click(await screen.findByRole("button", { name: "Move “First” down" }));
    await waitFor(() => expect(within(lessons()[0]!).getByRole("textbox")).toHaveValue("Two"));

    await user.click(screen.getByRole("button", { name: "Remove “Three”" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(lessons()).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: "Use this plan" }));
    expect(await screen.findByRole("button", { name: "Next lesson: Two" })).toBeInTheDocument();
    expect((await listCurriculumItems(curriculum.id)).map((i) => i.title)).toEqual(["Two", "First"]);
  });
});

describe("StudyPlanView deleting", () => {
  it("says what goes with the plan and keeps written notes reachable", async () => {
    await addReadySource();
    const { items } = await addPlan("Waves");
    const written = await createDraftLessonNoteForItem(items[0]!.id);
    await new Promise((resolve) => setTimeout(resolve, 2));
    await updateLessonNote(written.id, { contentMarkdown: "mine" });
    await createDraftLessonNoteForItem(items[1]!.id);
    const user = renderView();

    await user.click(await screen.findByRole("button", { name: "Delete plan" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("3 lessons");
    expect(dialog).toHaveTextContent("1 untouched outline");
    expect(dialog).toHaveTextContent("1 lesson note you or the AI wrote stays");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    const link = await screen.findByRole("link", { name: "One" });
    expect(link).toHaveAttribute("href", `/w/${ws}/study/${written.id}`);
    expect(await db.curricula.count()).toBe(0);
    expect(await db.lessonNotes.count()).toBe(1);
  });
});
