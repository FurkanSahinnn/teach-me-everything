import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DeckRecord, FlashcardRecord } from "@/lib/db/types";
import { AnkiExportDialog } from "./AnkiExportDialog";

const save = vi.fn();
const apkg = vi.fn();
const text = vi.fn();
const toast = vi.fn();
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/lib/anki/save", () => ({ saveExport: (...args: unknown[]) => save(...args) }));
vi.mock("@/lib/anki/export", () => ({ buildApkg: (input: unknown) => apkg(input), buildAnkiTextFile: (input: unknown) => text(input) }));

const decks = [{ id: "d1", name: "Fizik" }] as DeckRecord[];
const cards = [
  { id: "a", deckId: "d1", reviewCount: 3 },
  { id: "b", reviewCount: 0 },
] as FlashcardRecord[];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AnkiExportDialog", () => {
  it("saves a package for the chosen deck, with progress on request", async () => {
    apkg.mockResolvedValue(new Uint8Array([1]));
    save.mockResolvedValue("saved");
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<AnkiExportDialog workspaceName="Alan: 1" cards={cards} decks={decks} initialDeckId="d1" onClose={onClose} />);

    await user.click(screen.getByRole("checkbox", { name: /review progress/ }));
    await user.click(screen.getByRole("button", { name: "Export 1 card" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(apkg.mock.calls[0]![0]).toMatchObject({ includeProgress: true, cards: [{ id: "a" }] });
    expect(save).toHaveBeenCalledWith(new Uint8Array([1]), "Fizik.apkg");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
  });

  it("writes text for the whole workspace and shows why saving failed", async () => {
    text.mockResolvedValue("x");
    save.mockRejectedValue("fs.write_file not allowed");
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<AnkiExportDialog workspaceName="Alan: 1" cards={cards} decks={decks} onClose={onClose} />);

    await user.click(screen.getByRole("radio", { name: /Text file/ }));
    expect(screen.queryByRole("checkbox", { name: /review progress/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Export 2 cards" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("fs.write_file not allowed");
    expect(save).toHaveBeenCalledWith("x", "Alan 1.txt");
    expect(onClose).not.toHaveBeenCalled();
  });
});
