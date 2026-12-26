import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addChunk } from "@/lib/db/chunks";
import { createHighlight } from "@/lib/db/highlights";
import { db } from "@/lib/db/schema";
import { createSource } from "@/lib/db/sources";
import { ReaderHighlightsButton, WorkspaceHighlightsStat } from "./HighlightEntryPoints";
import { HighlightsModal } from "./HighlightsModal";

const push = vi.fn();
const toast = vi.fn();
const generateQuiz = vi.fn();
const generateCards = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next-intl", () => ({ useTranslations: () => () => "Highlight" }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/i18n/IntlProvider", () => {
  const pick = (_tr: string, en: string) => en;
  return { useLocalePick: () => pick };
});
vi.mock("@/lib/ai/anthropic-credential", () => ({
  resolveChatCredentialForPreset: async () => ({ apiKey: "k" }),
  resolvePresetEndpoint: () => ({ baseUrl: "", keyless: false }),
}));
vi.mock("@/lib/ai/model-options", () => ({
  findChatOption: () => ({ presetId: "p", modelId: "m", label: "Model" }),
}));
vi.mock("@/lib/ai/quiz-gen", async (original) => ({
  ...(await original<typeof import("@/lib/ai/quiz-gen")>()),
  runQuizGen: (args: unknown) => generateQuiz(args),
}));
vi.mock("@/lib/ai/flashcard-gen", async (original) => ({
  ...(await original<typeof import("@/lib/ai/flashcard-gen")>()),
  runFlashcardGen: (args: unknown) => generateCards(args),
}));

let sourceId = "";
beforeEach(async () => {
  await db.delete();
  await db.open();
  for (const mock of [push, toast, generateQuiz, generateCards]) mock.mockReset();
  sourceId = (await createSource({ workspaceId: "ws", type: "pdf", title: "Optics", ingestStatus: "ready" })).id;
  await addChunk({ id: "c1", sourceId, workspaceId: "ws", index: 0, text: "Light bends in glass.", tokenCount: 1, section: "Light", page: 2 });
  await addChunk({ id: "c2", sourceId, workspaceId: "ws", index: 1, text: "Waves carry energy.", tokenCount: 1, section: "Waves" });
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

const mark = (id: string, text: string, extra: { chunkId?: string; userNote?: string } = {}) =>
  createHighlight({ id, sourceId, workspaceId: "ws", text, color: "c", spanStart: 0, spanEnd: 0, ...extra });

async function markThree() {
  await mark("lost", "Gone after a re-chunk", { chunkId: "old" });
  await mark("later", "carry energy", { chunkId: "c2" });
  await mark("first", "bends in glass", { chunkId: "c1", userNote: "Exam!" });
}

it("lists highlights in document order with their place and note, and calls no model", async () => {
  await markThree();
  render(<HighlightsModal workspaceId="ws" sourceId={sourceId} onClose={() => {}} />);

  const rows = await screen.findAllByRole("listitem");
  expect(rows.map((row) => within(row).getByRole("checkbox"))).toHaveLength(3);
  expect(rows[0]).toHaveTextContent(/bends in glass.*Exam!.*Light · p\. 2/);
  expect(within(rows[0]!).getByRole("link", { name: /Open in source/ }))
    .toHaveAttribute("href", `/w/ws/read/${sourceId}?chunk=c1`);
  expect(rows[1]).toHaveTextContent(/carry energy.*Waves/);
  expect(rows[2]).toHaveTextContent(/not found/);
  expect(within(rows[2]!).queryByRole("link")).not.toBeInTheDocument();
  expect(screen.getByText("3 / 3 selected")).toBeInTheDocument();
  expect(generateCards).not.toHaveBeenCalled();
  expect(generateQuiz).not.toHaveBeenCalled();
});

it("stores a quiz from the chosen highlights only, each question linked to its passage", async () => {
  await markThree();
  generateQuiz.mockResolvedValue({
    items: [
      { kind: "open", q: "A", rubric: "r", sourceChunkId: "#2" },
      { kind: "open", q: "B", rubric: "r", sourceChunkId: "#7", sourceSection: "Invented" },
    ],
    model: "m",
  });
  const user = userEvent.setup();
  render(<HighlightsModal workspaceId="ws" sourceId={sourceId} onClose={() => {}} />);
  await user.click(await screen.findByRole("checkbox", { name: "Gone after a re-chunk" }));
  await user.click(screen.getByRole("button", { name: /Create quiz/ }));
  expect(screen.getByText(/Estimated cost: price unknown/)).toBeInTheDocument();
  expect(generateQuiz).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: /Generate 5 questions/ }));

  await waitFor(() => expect(push).toHaveBeenCalled());
  const sent = generateQuiz.mock.calls[0]![0] as { chunks: { text: string }[] };
  expect(sent).toMatchObject({ fromHighlights: true, requireCitations: true, count: 5 });
  expect(sent.chunks).toHaveLength(2);
  expect(JSON.stringify(sent.chunks)).not.toContain("Gone after");
  const [session] = await db.quizSessions.toArray();
  expect(session).toMatchObject({ sourceId, workspaceId: "ws" });
  expect(session?.items).toEqual([
    { kind: "open", q: "A", rubric: "r", sourceChunkId: "c2", sourceSection: "Waves" },
    { kind: "open", q: "B", rubric: "r" },
  ]);
  expect(push).toHaveBeenCalledWith(`/w/ws/quiz?session=${session!.id}`);
});

it("opens the card generator with the chosen highlights and comes back to the same choice", async () => {
  await markThree();
  const user = userEvent.setup();
  render(<HighlightsModal workspaceId="ws" sourceId={sourceId} onClose={() => {}} />);
  await user.click(await screen.findByRole("checkbox", { name: "Select all" }));
  expect(screen.getByRole("button", { name: /Generate cards/ })).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: "carry energy" }));
  await user.click(screen.getByRole("button", { name: /Generate cards/ }));

  expect(await screen.findByText(/from the 1 highlight you picked/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await screen.findByText("1 / 3 selected")).toBeInTheDocument();
  expect(generateCards).not.toHaveBeenCalled();
});

it("writes a note without AI and offers to open it", async () => {
  await markThree();
  const user = userEvent.setup();
  render(<HighlightsModal workspaceId="ws" sourceId={sourceId} onClose={() => {}} />);
  await user.click(await screen.findByRole("button", { name: "Create note" }));

  await waitFor(() => expect(toast).toHaveBeenCalled());
  const [note] = await db.notes.toArray();
  expect(note?.content).toMatch(/> bends in glass[^]*Exam![^]*> carry energy[^]*> Gone after[^]*\[\[source:/);
  (toast.mock.calls[0]![0] as { action: { onClick: () => void } }).action.onClick();
  expect(push).toHaveBeenCalledWith(`/w/ws/notes?id=${note!.id}`);
});

it("deletes a highlight only on the second press", async () => {
  await mark("first", "bends in glass", { chunkId: "c1" });
  const user = userEvent.setup();
  render(<HighlightsModal workspaceId="ws" sourceId={sourceId} onClose={() => {}} />);
  await user.click(await screen.findByRole("button", { name: "Delete" }));
  expect(await db.highlights.count()).toBe(1);
  await user.click(screen.getByRole("button", { name: "Press again to delete" }));
  expect(await screen.findByText("No highlights yet")).toBeInTheDocument();
  expect(await db.highlights.count()).toBe(0);
});

it("tells the reader how to highlight when there is nothing yet", async () => {
  const user = userEvent.setup();
  render(<ReaderHighlightsButton workspaceId="ws" sourceId={sourceId} count={0} onJump={() => {}} />);
  await user.click(screen.getByRole("button", { name: "Highlights" }));
  expect(await screen.findByText(/press “Highlight”/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Generate cards/ })).not.toBeInTheDocument();
});

it("closes and lets the open reader jump by itself", async () => {
  await mark("first", "bends in glass", { chunkId: "c1" });
  const onJump = vi.fn();
  const user = userEvent.setup();
  render(<ReaderHighlightsButton workspaceId="ws" sourceId={sourceId} count={1} onJump={onJump} />);
  await user.click(screen.getByRole("button", { name: "Highlights · 1" }));
  await user.click(await screen.findByRole("button", { name: /Open in source/ }));
  expect(onJump).toHaveBeenCalledWith("c1");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("starts the overview with the source marked last and switches between marked sources", async () => {
  await mark("first", "bends in glass", { chunkId: "c1" });
  const other = await createSource({ workspaceId: "ws", type: "pdf", title: "Atoms", ingestStatus: "ready" });
  await createSource({ workspaceId: "ws", type: "pdf", title: "Unmarked", ingestStatus: "ready" });
  await db.highlights.add({
    id: "atom", sourceId: other.id, workspaceId: "ws", text: "Electrons orbit", color: "c",
    spanStart: 0, spanEnd: 0, createdAt: Date.now() + 1000, updatedAt: 1,
  });
  const user = userEvent.setup();
  render(<WorkspaceHighlightsStat workspaceId="ws" />);
  await user.click(await screen.findByRole("button", { name: /2\s*highlights/ }));

  expect(await screen.findByRole("checkbox", { name: "Electrons orbit" })).toBeChecked();
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Atoms (1)", "Optics (1)"]);
  await user.selectOptions(screen.getByRole("combobox", { name: "Source" }), "Optics (1)");
  expect(await screen.findByRole("checkbox", { name: "bends in glass" })).toBeInTheDocument();
  expect(screen.queryByText("Electrons orbit")).not.toBeInTheDocument();
});
