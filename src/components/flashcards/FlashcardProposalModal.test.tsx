import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "@/lib/db/schema";
import { FlashcardProposalModal } from "./FlashcardProposalModal";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

const passage = { id: "n1", path: "Fizik/Giriş.md", line: 4, text: "Foton enerjisi frekans ile artar." };
const notes = { folderId: "f", folderPath: "Kasa/Fizik", noteIds: ["n1"], presetId: "anthropic" };

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

describe("FlashcardProposalModal with cards made from notes", () => {
  it("shows each card's note link, flags a card without one, and saves the links into the folder's deck", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <FlashcardProposalModal
        open
        onClose={onClose}
        workspaceId="ws"
        cards={[
          { question: "Foton enerjisi neye bağlı?", answer: "Frekansa", notePassages: [passage] },
          { question: "Işık nedir?", answer: "Dalga", notePassages: [] },
        ]}
        estimatedCostUsd={0}
        fallbackDeck={{ name: "Fizik", nameEn: "Fizik" }}
        provenance={{ kind: "notes", notes, model: "claude-sonnet-4-6" }}
      />,
    );

    expect(await screen.findByRole("button", { name: "Open in note: Fizik/Giriş.md, line 5" })).toBeInTheDocument();
    expect(screen.getAllByText("No note link")).toHaveLength(1);
    expect(screen.getByRole("combobox", { name: "Destination deck" })).toHaveDisplayValue("Fizik");

    await user.click(screen.getByRole("button", { name: "Save 2 cards" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = await db.flashcards.toArray();
    const linked = saved.find((card) => card.question.startsWith("Foton"));
    expect(linked?.notePassages).toEqual([passage]);
    expect(linked?.generatedFrom).toMatchObject({ kind: "notes", notes, model: "claude-sonnet-4-6" });
    expect(saved.find((card) => card.question.startsWith("Işık"))?.notePassages).toBeUndefined();
    expect((await db.decks.toArray()).map((deck) => deck.name)).toEqual(["Fizik"]);
  });
});

it("asks before Esc throws generated cards away", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(
    <FlashcardProposalModal open onClose={onClose} workspaceId="ws" cards={[{ question: "Q", answer: "A" }]}
      estimatedCostUsd={0.01} provenance={{ kind: "batch", model: "m" }} />,
  );
  await screen.findByRole("button", { name: "Save 1 card" });

  await user.keyboard("{Escape}");
  expect(onClose).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Keep editing" }));
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Discard cards" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});
