import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FlashcardRecord } from "@/lib/db/types";
import { FlashcardStudySession } from "./FlashcardStudySession";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

afterEach(cleanup);

const card: FlashcardRecord = {
  id: "c1", workspaceId: "ws", question: "Foton enerjisi neye bağlı?", answer: "Frekansa", tags: [],
  notePassages: [{ id: "n1", path: "Fizik/Giriş.md", line: 4, text: "Foton enerjisi frekans ile artar." }],
  ease: 2.5, interval: 0, repetitions: 0, dueAt: 0, lastReviewedAt: null, lastRating: null,
  reviewCount: 0, successCount: 0, againCount: 0, leech: false, createdAt: 1, updatedAt: 1,
};

it("shows the note a card was made from once the answer is revealed", async () => {
  const user = userEvent.setup();
  render(<FlashcardStudySession queue={["c1"]} cards={[card]} title="Fizik" onExit={() => {}} />);

  expect(screen.queryByRole("button", { name: /Open in note/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Show answer/ }));

  expect(screen.getByRole("button", { name: "Open in note: Fizik/Giriş.md, line 5" })).toBeInTheDocument();
});
