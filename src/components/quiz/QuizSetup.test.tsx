import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addChunk } from "@/lib/db/chunks";
import { db } from "@/lib/db/schema";
import { createSource } from "@/lib/db/sources";
import { QuizSetup } from "./QuizSetup";

const generate = vi.fn();
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/ai/anthropic-credential", () => ({
  resolveChatCredentialForPreset: async () => ({ apiKey: "k" }),
  resolvePresetEndpoint: () => ({ baseUrl: "", keyless: false }),
}));
vi.mock("@/lib/ai/model-options", () => ({
  findChatOption: () => ({ presetId: "p", modelId: "m", label: "Model" }),
}));
vi.mock("@/lib/ai/quiz-gen", async (original) => ({
  ...(await original<typeof import("@/lib/ai/quiz-gen")>()),
  runQuizGen: () => generate(),
}));

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

it("stores each question with the id of its passage, not the number the model wrote", async () => {
  const source = await createSource({ workspaceId: "ws", type: "pdf", title: "Fizik", ingestStatus: "ready" });
  const chunk = await addChunk({ sourceId: source.id, workspaceId: "ws", index: 3, text: "x", tokenCount: 1, section: "Işık" });
  generate.mockResolvedValue({
    items: [
      { kind: "open", q: "A", rubric: "r", sourceChunkId: "#3" },
      { kind: "open", q: "B", rubric: "r", sourceChunkId: "#40", sourceSection: "Ek" },
    ],
    model: "m",
  });
  const onStart = vi.fn();
  render(<QuizSetup workspaceId="ws" sources={[source]} onStart={onStart} onResume={() => {}} />);
  await userEvent.setup().click(screen.getByRole("button", { name: /create|start|generate/i }));

  await waitFor(() => expect(onStart).toHaveBeenCalled());
  expect((await db.quizSessions.toArray())[0]?.items).toEqual([
    { kind: "open", q: "A", rubric: "r", sourceChunkId: chunk.id, sourceSection: "Işık" },
    { kind: "open", q: "B", rubric: "r", sourceSection: "Ek" },
  ]);
});
