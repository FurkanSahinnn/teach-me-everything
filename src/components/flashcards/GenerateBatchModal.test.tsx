import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addChunk } from "@/lib/db/chunks";
import { db } from "@/lib/db/schema";
import { createSource } from "@/lib/db/sources";
import { GenerateBatchModal } from "./GenerateBatchModal";

const toast = vi.fn();
const generate = vi.fn();
let keyless = false;
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/ai/anthropic-credential", () => ({
  resolveChatCredentialForPreset: async () => ({ apiKey: "k" }),
  resolvePresetEndpoint: () => ({ baseUrl: "", keyless }),
}));
vi.mock("@/lib/ai/model-options", () => ({
  findChatOption: () => ({ presetId: "p", modelId: "m", label: "Model" }),
}));
vi.mock("@/lib/ai/flashcard-gen", async (original) => ({
  ...(await original<typeof import("@/lib/ai/flashcard-gen")>()),
  runFlashcardGen: (args: unknown) => generate(args),
}));

beforeEach(async () => {
  await db.delete();
  await db.open();
  toast.mockClear();
  keyless = false;
  generate.mockReset().mockResolvedValue({
    cards: [{ cloze: "A {{c1::b}}", question: "A [...]", answer: "b" }],
    dropped: 2, usage: {}, estimatedCostUsd: 0, model: "m",
  });
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

async function open() {
  const source = await createSource({ workspaceId: "ws", type: "pdf", title: "Fizik", ingestStatus: "ready" });
  await addChunk({ sourceId: source.id, workspaceId: "ws", index: 0, text: "x", tokenCount: 1 });
  render(<GenerateBatchModal open workspaceId="ws" onClose={() => {}} />);
  await screen.findByRole("option", { name: "Fizik" });
}

it("asks for question-answer cards unless another type is chosen", async () => {
  const user = userEvent.setup();
  await open();
  expect(screen.getByRole("radio", { name: "Question–answer" })).toBeChecked();

  await user.click(screen.getByRole("button", { name: /Generate 10 cards/ }));

  await waitFor(() => expect(generate).toHaveBeenCalled());
  expect(generate.mock.calls[0]![0]).not.toHaveProperty("cardType");
});

it("asks for blanks without the two-language option and reports dropped items", async () => {
  const user = userEvent.setup();
  await open();
  await user.click(screen.getByRole("radio", { name: "Both" }));
  await user.click(screen.getByRole("radio", { name: "Fill in the blank" }));

  expect(screen.queryByRole("radio", { name: "Both" })).not.toBeInTheDocument();
  expect(screen.getByText(/one language only/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Generate 10 cards/ }));

  await waitFor(() => expect(generate).toHaveBeenCalled());
  expect(generate.mock.calls[0]![0]).toMatchObject({ cardType: "cloze" });
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "2 invalid items were left out" })));
});

it("does not call an unpriced model free unless it needs no key", async () => {
  await open();
  expect(screen.getByText("Estimated cost: price unknown")).toBeInTheDocument();
  cleanup();
  keyless = true;
  render(<GenerateBatchModal open workspaceId="ws" onClose={() => {}} />);
  expect(await screen.findByText("Estimated cost: free")).toBeInTheDocument();
});

it("saves each card with the passage it was made from", async () => {
  generate.mockResolvedValue({
    cards: [
      { question: "Q1", answer: "A1", sourceChunkId: "#0" },
      { question: "Q2", answer: "A2", sourceChunkId: "#8" },
    ],
    usage: {}, estimatedCostUsd: 0, model: "m",
  });
  const user = userEvent.setup();
  await open();
  await user.click(screen.getByRole("button", { name: /Generate 10 cards/ }));
  await user.click(await screen.findByRole("button", { name: /Save 2 cards/ }));

  await waitFor(async () => expect(await db.flashcards.count()).toBe(2));
  const chunk = await db.chunks.toCollection().first();
  const cards = await db.flashcards.toArray();
  expect(cards.find((card) => card.question === "Q1")?.chunkId).toBe(chunk!.id);
  expect(cards.find((card) => card.question === "Q2")?.chunkId).toBeUndefined();
});
