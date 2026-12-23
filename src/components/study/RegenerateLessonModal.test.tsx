// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LessonNoteGenError } from "@/lib/ai/lesson-note-generation";
import { bulkAddChunks } from "@/lib/db/chunks";
import { db } from "@/lib/db/schema";
import { createSource } from "@/lib/db/sources";
import { createCurriculum, createDraftLessonNoteForItem } from "@/lib/db/study";
import { RegenerateLessonModal } from "./RegenerateLessonModal";

const stable = vi.hoisted(() => ({ toast: vi.fn() }));
const ai = vi.hoisted(() => ({ generate: vi.fn() }));

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: stable.toast }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/ai/anthropic-credential", () => ({
  resolvePresetEndpoint: () => ({ keyless: true }),
  resolveChatCredentialForPreset: async () => ({ apiKey: "k" }),
}));
vi.mock("@/lib/ai/lesson-note-generation", async (original) => ({
  ...(await original<typeof import("@/lib/ai/lesson-note-generation")>()),
  generateLessonNote: ai.generate,
}));

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

it("treats a cancel as a cancel, not as a failure", async () => {
  const source = await createSource({ workspaceId: "ws", type: "pdf", title: "waves.pdf" });
  const [chunk] = await bulkAddChunks([
    { workspaceId: "ws", sourceId: source.id, index: 0, text: "Waves.", tokenCount: 2 },
  ]);
  const { items } = await createCurriculum({
    workspaceId: "ws",
    title: "Waves",
    sourceIds: [source.id],
    items: [
      {
        title: "One",
        objective: "o",
        sourceRefs: [{ sourceId: source.id, chunkIds: [chunk!.id] }],
        prerequisites: [],
        estimatedMinutes: 20,
      },
    ],
  });
  const note = await createDraftLessonNoteForItem(items[0]!.id);
  ai.generate.mockImplementation(
    ({ signal }: { signal: AbortSignal }) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () =>
          reject(new LessonNoteGenError("aborted", "Lesson note generation aborted")),
        );
      }),
  );
  const user = userEvent.setup();
  render(
    <RegenerateLessonModal
      open
      onClose={vi.fn()}
      workspaceId="ws"
      workspace={{ name: "Physics" }}
      note={note}
      item={items[0]!}
    />,
  );

  const run = screen.getByRole("button", { name: "Regenerate" });
  await waitFor(() => expect(run).toBeEnabled());
  await user.click(run);
  await waitFor(() => expect(ai.generate).toHaveBeenCalled());
  await user.click(screen.getByRole("button", { name: "Cancel" }));

  await waitFor(() => expect(stable.toast).toHaveBeenCalled());
  expect(stable.toast).toHaveBeenCalledWith(
    expect.objectContaining({ variant: "info", title: "Cancelled" }),
  );
});
