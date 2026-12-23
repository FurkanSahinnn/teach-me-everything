// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import StudyLessonPage from "./page";

const route = vi.hoisted(() => ({ lessonId: "one" }));
const data = vi.hoisted(() => ({ update: vi.fn<(id: string, patch: unknown) => Promise<void>>() }));
const stable = vi.hoisted(() => ({ toast: vi.fn(), empty: [] as never[] }));

vi.mock("next/navigation", () => ({ notFound: () => {}, useRouter: () => ({ push: () => {} }) }));
vi.mock("@/lib/utils/route-params", () => ({ useRouteParams: () => ({ id: "ws", lessonId: route.lessonId }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: stable.toast }) }));
vi.mock("@/lib/db/hooks", () => ({
  useLessonNote: (id: string) =>
    id === "deleted"
      ? null
      : { id, workspaceId: "ws", title: id, contentMarkdown: `text of ${id}`, sourceRefs: stable.empty },
  useWorkspace: () => ({ id: "ws", name: "Ders" }),
  useCurriculumItem: () => undefined,
  useChunksByIds: () => stable.empty,
  useStudyJournalEntries: () => stable.empty,
  useSources: () => stable.empty,
}));
vi.mock("@/lib/db/study", () => ({ updateLessonNote: data.update, createStudyJournalEntry: vi.fn() }));
vi.mock("@/components/shell/AppShell", () => ({
  AppShell: ({ children, topbarActions }: { children: React.ReactNode; topbarActions?: React.ReactNode }) => (
    <>{topbarActions}{children}</>
  ),
}));
vi.mock("@/components/markdown/MarkdownPreview", () => ({ MarkdownPreview: () => null }));
vi.mock("@/components/study/RegenerateLessonModal", () => ({ RegenerateLessonModal: () => null }));
vi.mock("@/components/study/LessonPlanNav", () => ({ LessonPlanNav: () => null }));

const textarea = () => screen.getByTestId("lesson-note-editor") as HTMLTextAreaElement;
function typeInto(value: string) {
  fireEvent.click(screen.getByTitle("Edit"));
  fireEvent.change(textarea(), { target: { value } });
}
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  route.lessonId = "one";
  data.update.mockReset().mockResolvedValue(undefined);
  stable.toast.mockReset();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("StudyLessonPage with a deleted lesson", () => {
  it("says so instead of loading forever", () => {
    route.lessonId = "deleted";
    render(<StudyLessonPage />);
    expect(screen.getByText("Lesson not found")).toBeTruthy();
  });
});

describe("StudyLessonPage and the study plan", () => {
  it("links back to the plan", () => {
    render(<StudyLessonPage />);
    expect(screen.getByRole("link", { name: "Study plan" })).toHaveAttribute("href", "/w/ws/study");
  });
});

describe("StudyLessonPage autosave", () => {
  it("saves the last typing when the page is left before the delay", () => {
    const view = render(<StudyLessonPage />);
    typeInto("changed");
    view.unmount();
    expect(data.update.mock.calls).toEqual([["one", { contentMarkdown: "changed" }]]);
  });

  it("saves to the lesson that was typed in when the route moves to another lesson", async () => {
    const view = render(<StudyLessonPage />);
    typeInto("changed");
    route.lessonId = "two";
    view.rerender(<StudyLessonPage />);
    await wait(2000);
    expect(data.update.mock.calls).toEqual([["one", { contentMarkdown: "changed" }]]);
    // The draft of lesson one must not stay editable under lesson two.
    expect(screen.queryByTestId("lesson-note-editor")).toBeNull();
  });

  it("reports a failed save and keeps the draft for the next try", async () => {
    data.update.mockRejectedValueOnce(new Error("quota"));
    render(<StudyLessonPage />);
    typeInto("changed");
    await wait(1500);
    expect(stable.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error", description: "quota" }),
    );
    expect(screen.getByTestId("autosave-status")).toHaveTextContent("Not saved");
    fireEvent.click(screen.getByTitle("Preview"));
    await wait(0);
    expect(data.update).toHaveBeenLastCalledWith("one", { contentMarkdown: "changed" });
    expect(data.update).toHaveBeenCalledTimes(2);
  });
});
