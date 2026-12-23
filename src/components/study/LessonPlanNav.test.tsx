// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "@/lib/db/schema";
import { createCurriculum, listCurriculumItems } from "@/lib/db/study";
import { LessonPlanNav } from "./LessonPlanNav";

const nav = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

beforeEach(async () => {
  await db.delete();
  await db.open();
  nav.push.mockReset();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

it("moves between lessons and marks this one done", async () => {
  const { curriculum, items } = await createCurriculum({
    workspaceId: "ws",
    title: "Waves",
    sourceIds: [],
    status: "active",
    items: ["One", "Two", "Three"].map((title) => ({
      title,
      objective: title,
      sourceRefs: [{ sourceId: "src" }],
      prerequisites: [],
      estimatedMinutes: 20,
    })),
  });
  const user = userEvent.setup();
  render(<LessonPlanNav workspaceId="ws" item={items[1]!} />);

  expect(await screen.findByRole("button", { name: "Previous lesson: One" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Mark done" }));
  await waitFor(async () =>
    expect((await listCurriculumItems(curriculum.id))[1]?.status).toBe("done"),
  );

  await user.click(screen.getByRole("button", { name: "Next lesson: Three" }));
  await waitFor(() => expect(nav.push).toHaveBeenCalled());
  const [note] = await db.lessonNotes.where("curriculumItemId").equals(items[2]!.id).toArray();
  expect(nav.push).toHaveBeenCalledWith(`/w/ws/study/${note?.id}`);
});
