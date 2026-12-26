// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createNote } from "@/lib/db/notes";
import { db } from "@/lib/db/schema";
import { usePrefs } from "@/stores/prefs";
import type { RoadmapNodeRecord, RoadmapRecord } from "@/lib/roadmap/types";
import { NodeInspector } from "./NodeInspector";

const mocks = vi.hoisted(() => ({
  lesson: vi.fn(),
  cards: vi.fn(),
  toast: vi.fn(),
  push: vi.fn(),
  related: [] as object[],
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/roadmap/related", () => ({
  retrieveRelatedChunks: async () => ({ chunks: mocks.related.map((chunk) => ({ chunk })) }),
  distinctSourcesFromChunks: () => [],
}));
vi.mock("@/lib/roadmap/lesson-gen", async (original) => ({
  ...(await original<typeof import("@/lib/roadmap/lesson-gen")>()),
  runRoadmapLesson: mocks.lesson,
}));
vi.mock("@/lib/ai/flashcard-gen", async (original) => ({
  ...(await original<typeof import("@/lib/ai/flashcard-gen")>()),
  runFlashcardGen: mocks.cards,
}));

const initialBindings = usePrefs.getState().modelBindings;
const roadmap = { id: "r1", workspaceId: "ws", title: "Physics", level: "beginner", timeframe: "1w", model: "x" } as unknown as RoadmapRecord;
const node = (patch: Partial<RoadmapNodeRecord> = {}) =>
  ({ id: "n1", roadmapId: "r1", parentId: null, depth: 0, title: "Waves", description: "About waves.", status: "todo", ...patch }) as RoadmapNodeRecord;

async function renderInspector(record: RoadmapNodeRecord) {
  await db.roadmapNodes.add(record);
  return render(
    <NodeInspector roadmap={roadmap} node={record} hasChildren={false} pendingPrerequisites={[]}
      onSelectPrerequisite={() => {}} onClose={() => {}} />,
  );
}

/** A promise the test resolves by hand, to unmount while a run is in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  vi.clearAllMocks();
  mocks.related = [];
  usePrefs.setState({
    customEndpoints: [{ id: "lan", label: "LAN", baseUrl: "http://localhost:11434/v1" }] as never,
    modelBindings: { ...initialBindings, summary: "custom:lan::llama3", flashcardGen: "custom:lan::llama3" },
  });
  mocks.lesson.mockResolvedValue({ body: "Fresh lesson.", estimatedCostUsd: 0 });
});
afterEach(async () => {
  cleanup();
  usePrefs.setState({ customEndpoints: [], modelBindings: initialBindings });
  await db.delete();
});

describe("NodeInspector lesson", () => {
  it("never overwrites a note the user edited: the new lesson becomes a separate linked note", async () => {
    const old = await createNote({ workspaceId: "ws", title: "Waves", content: "# Waves\n\nMy own notes.\n" });
    const user = userEvent.setup();
    await renderInspector(node({ noteId: old.id }));

    await user.click(screen.getByRole("button", { name: "Regenerate lesson" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());

    expect((await db.notes.get(old.id))?.content).toBe("# Waves\n\nMy own notes.\n");
    const linked = (await db.roadmapNodes.get("n1"))?.noteId;
    expect(linked).not.toBe(old.id);
    expect((await db.notes.get(linked!))?.content).toContain("Fresh lesson.");
  });

  it("fills the linked note when it still holds only the seeded stub", async () => {
    const stub = await createNote({ workspaceId: "ws", title: "Waves", content: "# Waves\n\nAbout waves.\n" });
    const user = userEvent.setup();
    await renderInspector(node({ noteId: stub.id }));

    await user.click(screen.getByRole("button", { name: "Regenerate lesson" }));
    await waitFor(async () => expect((await db.notes.get(stub.id))?.content).toContain("Fresh lesson."));
    expect(await db.notes.count()).toBe(1);
  });

  it("saves the lesson to its step even after another step was selected", async () => {
    const run = deferred<{ body: string; estimatedCostUsd: number }>();
    mocks.lesson.mockReturnValue(run.promise);
    const user = userEvent.setup();
    const view = await renderInspector(node());

    await user.click(screen.getByRole("button", { name: "Generate lesson" }));
    await waitFor(() => expect(mocks.lesson).toHaveBeenCalled());
    view.unmount();
    run.resolve({ body: "Late lesson.", estimatedCostUsd: 0.01 });

    await waitFor(async () => expect((await db.roadmapNodes.get("n1"))?.noteId).toBeDefined());
    expect((await db.notes.toArray())[0]?.content).toContain("Late lesson.");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("saves generated cards to their step even after another step was selected", async () => {
    const run = deferred<unknown>();
    mocks.cards.mockReturnValue(run.promise);
    const user = userEvent.setup();
    const view = await renderInspector(node());

    await user.click(screen.getByRole("button", { name: "Make flashcards" }));
    await waitFor(() => expect(mocks.cards).toHaveBeenCalled());
    view.unmount();
    run.resolve({ cards: [{ question: "Q", answer: "A" }], model: "m", estimatedCostUsd: 0 });

    await waitFor(async () => expect((await db.roadmapNodes.get("n1"))?.deckId).toBeDefined());
    expect(await db.flashcards.count()).toBe(1);
    expect(mocks.push).not.toHaveBeenCalled();
  });
});

it("warns when the flashcard answer was cut off", async () => {
  mocks.cards.mockResolvedValue({ cards: [{ question: "Q", answer: "A" }], model: "m", estimatedCostUsd: 0, truncated: true });
  const user = userEvent.setup();
  await renderInspector(node());

  await user.click(screen.getByRole("button", { name: "Make flashcards" }));

  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({
    variant: "warn",
    description: "1 of 8 requested items were produced.",
  })));
});

it("links each card to its passage even when two sources number their passages alike", async () => {
  mocks.related = [
    { id: "ck_a", sourceId: "s1", index: 2, text: "a", section: "Waves" },
    { id: "ck_b", sourceId: "s2", index: 2, text: "b", section: "Light" },
  ];
  // Answers with the number it was shown for the passage "b".
  mocks.cards.mockImplementation(async ({ chunks }: { chunks: { index: number; text: string }[] }) => ({
    cards: [{ question: "Q", answer: "A", sourceChunkId: `#${chunks.find((c) => c.text === "b")!.index}` }],
    model: "m", estimatedCostUsd: 0,
  }));
  const user = userEvent.setup();
  await renderInspector(node());
  await user.click(screen.getByRole("button", { name: "Make flashcards" }));

  await waitFor(async () => expect(await db.flashcards.count()).toBe(1));
  expect((await db.flashcards.toArray())[0]).toMatchObject({
    chunkId: "ck_b", citations: [{ sourceId: "s2", section: "Light" }],
  });
});
