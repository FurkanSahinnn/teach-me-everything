import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQuizSession } from "@/lib/db/quiz-sessions";
import { db } from "@/lib/db/schema";
import { QuizSession } from "./QuizSession";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

it("links a checked question back to the note passage it was made from", async () => {
  const notePassage = { id: "n1", path: "Fizik/Giriş.md", line: 4, text: "Foton enerjisi frekans ile artar." };
  const session = await createQuizSession({
    workspaceId: "ws",
    items: [{ kind: "mcq", q: "Foton enerjisi neye bağlı?", choices: ["Frekans", "Kütle", "Renk", "Ses"], correctIndex: 0, notePassage }],
    notesOrigin: { folderId: "f", folderPath: "Kasa/Fizik", noteIds: ["n1"], presetId: "anthropic" },
  });
  const user = userEvent.setup();
  render(<QuizSession sessionId={session.id} onClose={() => {}} onFinish={() => {}} />);

  expect(await screen.findByText("Foton enerjisi neye bağlı?")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Open in note/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("radio", { name: "Frekans" }));
  await user.click(screen.getByRole("button", { name: "Check answer" }));

  expect(await screen.findByRole("button", { name: "Open in note: Fizik/Giriş.md, line 5" })).toBeInTheDocument();
});
