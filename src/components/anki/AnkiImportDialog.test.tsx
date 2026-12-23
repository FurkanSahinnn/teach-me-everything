import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AnkiError, type AnkiCard, type ReadResult } from "@/lib/anki/types";
import { listDecksByWorkspace, listFlashcardsByWorkspace } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import { AnkiImportDialog } from "./AnkiImportDialog";

const parse = vi.fn();
const cancel = vi.fn();
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/anki/parse", () => ({ parseAnkiFile: (file: File) => ({ promise: parse(file), cancel }) }));

const card = (deck: string, question: string, extra: Partial<AnkiCard> = {}): AnkiCard =>
  ({ deck, question, answer: "c", tags: [], ...extra });
const result = (cards: AnkiCard[], patch: Partial<ReadResult> = {}): ReadResult =>
  ({ cards, skipped: { emptyFront: 0, imageOnly: 0, cloze: 0, emptyAnswer: 0, tooLong: 0 }, mediaCards: 0, hasProgress: false, ...patch });

beforeEach(async () => {
  await db.delete();
  await db.open();
  parse.mockReset();
  cancel.mockReset();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

async function choose(onStartReview = vi.fn()) {
  const user = userEvent.setup();
  render(<AnkiImportDialog workspaceId="ws" onClose={() => {}} onStartReview={onStartReview} />);
  await user.upload(screen.getByLabelText("Anki file"), new File(["x"], "d.apkg"));
  return { user, onStartReview };
}

describe("AnkiImportDialog", () => {
  it("imports the chosen decks and offers to start reviewing", async () => {
    parse.mockResolvedValue(result(
      [card("Ana::Alt", "bir"), card("Ana::Alt", "iki"), card("Dil", "üç"), card("Ana::Alt", "askıda", { suspended: true })],
      { skipped: { emptyFront: 0, imageOnly: 2, cloze: 0, emptyAnswer: 0, tooLong: 3 } },
    ));
    const { user, onStartReview } = await choose();

    expect(await screen.findByRole("checkbox", { name: /Ana \/ Alt.*3 cards/ })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: /Keep my progress/ })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /suspended/i })).not.toBeChecked();
    expect(screen.getByText(/3 new cards.*20 new cards a day/)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Dil/ }));
    await user.click(screen.getByRole("button", { name: "Import 2 cards" }));

    expect(await screen.findByText("2 cards imported")).toBeInTheDocument();
    expect(screen.getByText(/2 cards with only a picture or sound/)).toBeInTheDocument();
    expect(screen.getByText(/3 cards too long/)).toBeInTheDocument();
    expect((await listDecksByWorkspace("ws")).map((deck) => deck.name)).toEqual(["Ana / Alt"]);
    await user.click(screen.getByRole("button", { name: "Start reviewing" }));
    expect(onStartReview).toHaveBeenCalled();
  });

  it("keeps progress only when switched on and reports duplicates", async () => {
    const progress = { ease: 2.2, interval: 5, repetitions: 2, lapses: 0, reviews: 2, dueAt: 99 };
    parse.mockResolvedValue(result([card("D", "bir", { progress }), card("D", "bir")], { hasProgress: true }));
    const { user } = await choose();

    await user.click(await screen.findByRole("checkbox", { name: /Keep my progress/ }));
    await user.click(screen.getByRole("button", { name: "Import 2 cards" }));

    expect(await screen.findByText(/1 card already in this workspace/)).toBeInTheDocument();
    expect((await listFlashcardsByWorkspace("ws"))[0]).toMatchObject({ interval: 5, reviewCount: 2 });
  });

  it("explains a file it cannot read and lets the reading be cancelled", async () => {
    parse.mockRejectedValueOnce(new AnkiError("encrypted"));
    const { user } = await choose();
    expect(await screen.findByRole("alert")).toHaveTextContent(/password/);

    parse.mockReturnValue(new Promise(() => {}));
    await user.upload(screen.getByLabelText("Anki file"), new File(["x"], "d.apkg"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(cancel).toHaveBeenCalled());
    expect(screen.getByLabelText("Anki file")).toBeInTheDocument();
  });

  it("says so when there is nothing to import", async () => {
    parse.mockResolvedValue(result([]));
    await choose();
    expect(await screen.findByText(/no cards that can be imported/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Import/ })).not.toBeInTheDocument();
  });
});
