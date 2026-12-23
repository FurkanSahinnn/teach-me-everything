import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createClozeCards, listFlashcardsByWorkspace } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import { FlashcardEditModal } from "./FlashcardEditModal";

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

const createIn = { workspaceId: "ws", deckId: "" };
const sentence = () => screen.getByRole("textbox", { name: "Sentence" }) as HTMLTextAreaElement;
const byIndex = async () =>
  (await listFlashcardsByWorkspace("ws")).sort((a, b) => a.cloze!.index - b.cloze!.index);

it("hides the selected words with the button and the shortcut, previews and saves one card per blank", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<FlashcardEditModal open onClose={onClose} card={null} createIn={createIn} />);

  await user.click(screen.getByRole("radio", { name: "Fill in the blank" }));
  await user.type(sentence(), "Işık bir dalgadır");
  expect(screen.getByRole("button", { name: "save" })).toBeDisabled();

  sentence().setSelectionRange(0, 4);
  await user.click(screen.getByRole("button", { name: /Hide/ }));
  expect(sentence()).toHaveValue("{{c1::Işık}} bir dalgadır");

  const start = sentence().value.indexOf("dalga");
  sentence().focus();
  sentence().setSelectionRange(start, start + 5);
  await user.keyboard("{Control>}{Shift>}H{/Shift}{/Control}");
  expect(sentence()).toHaveValue("{{c1::Işık}} bir {{c2::dalga}}dır");

  expect(screen.getByRole("list", { name: "Cards to be saved" }).children).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "save" }));

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect((await byIndex()).map((card) => card.answer)).toEqual(["Işık", "dalga"]);
});

it("accepts typed markup and explains a mistake", async () => {
  const user = userEvent.setup();
  render(<FlashcardEditModal open onClose={() => {}} card={null} createIn={createIn} />);
  await user.click(screen.getByRole("radio", { name: "Fill in the blank" }));

  await user.click(sentence());
  await user.paste("A {{c1::b");
  expect(screen.getByRole("alert")).toHaveTextContent("A blank is not closed");
  await user.paste("}} c");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "save" })).toBeEnabled();
});

it("edits the shared sentence and warns before a card is deleted", async () => {
  const [first] = await createClozeCards({ workspaceId: "ws", text: "{{c1::a}} ve {{c2::b}}" });
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<FlashcardEditModal open onClose={onClose} card={first!} />);

  await waitFor(() => expect(sentence()).toHaveValue("{{c1::a}} ve {{c2::b}}"));
  expect(screen.queryByRole("radio", { name: "Fill in the blank" })).not.toBeInTheDocument();
  await user.clear(sentence());
  await user.click(sentence());
  await user.paste("{{c1::x}} ve b");

  expect(await screen.findByRole("alert")).toHaveTextContent("1 card (c2) will be deleted");
  await user.click(screen.getByRole("button", { name: "Save and delete 1 card" }));

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const cards = await byIndex();
  expect(cards).toHaveLength(1);
  expect(cards[0]).toMatchObject({ id: first!.id, answer: "x", question: "[...] ve b" });
});

it("previews formatting and math only when the text has some", async () => {
  const user = userEvent.setup();
  render(<FlashcardEditModal open onClose={() => {}} card={null} createIn={createIn} />);
  const question = screen.getByRole("textbox", { name: "question_label" });

  await user.type(question, "Düz soru");
  expect(screen.queryByText("Preview")).not.toBeInTheDocument();
  await user.clear(question);
  await user.click(question);
  await user.paste("$x^2$ nedir?");
  expect(screen.getByText("Preview")).toBeInTheDocument();
  expect(document.querySelector(".katex")).not.toBeNull();
});

const FRANCE = "{{c1::Fransa}} başkenti {{c2::Paris}}, yıl 1789";

async function openSaved(user: ReturnType<typeof userEvent.setup>, onClose = () => {}) {
  const [first, second] = await createClozeCards({ workspaceId: "ws", text: FRANCE });
  await db.flashcards.update(second!.id, { interval: 60, reviewCount: 4 });
  render(<FlashcardEditModal open onClose={onClose} card={first!} />);
  await waitFor(() => expect(sentence()).toHaveValue(FRANCE));
  await user.clear(sentence());
  await user.click(sentence());
  return second!;
}

it("does not move a removed card's history to a newly hidden word", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const paris = await openSaved(user, onClose);
  await user.paste("{{c1::Fransa}} başkenti Paris, yıl 1789");
  const start = sentence().value.indexOf("1789");
  sentence().setSelectionRange(start, start + 4);
  await user.click(screen.getByRole("button", { name: /Hide/ }));

  expect(sentence().value).toContain("{{c3::1789}}");
  expect(screen.getByRole("alert")).toHaveTextContent("1 card (c2) will be deleted");
  expect(screen.getByText("New card")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Save and delete 1 card" }));

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(await db.flashcards.get(paris.id)).toBeUndefined();
  expect((await byIndex()).find((card) => card.answer === "1789")).toMatchObject({ interval: 0, reviewCount: 0 });
});

it("says so when a saved number now hides something else", async () => {
  const user = userEvent.setup();
  await openSaved(user);
  await user.paste("{{c1::Fransa}} başkenti Paris, yıl {{c2::1789}}");

  expect(screen.getByText(/Answer changed, it was “Paris”/)).toBeInTheDocument();
  expect(screen.getAllByText(/Answer changed/)).toHaveLength(1);
});

it("edits the extra note of a sentence without reporting a changed answer", async () => {
  const [first] = await createClozeCards({ workspaceId: "ws", text: "{{c1::a}} ve b", extra: "eski not" });
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<FlashcardEditModal open onClose={onClose} card={first!} />);
  const note = await screen.findByRole("textbox", { name: "Extra note (optional)" });
  await waitFor(() => expect(note).toHaveValue("eski not"));
  await waitFor(() => expect(screen.getByRole("button", { name: "save" })).toBeEnabled());
  expect(screen.queryByText(/Answer changed/)).not.toBeInTheDocument();

  await user.clear(note);
  await user.type(note, "yeni not");
  await user.click(screen.getByRole("button", { name: "save" }));

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect((await byIndex())[0]).toMatchObject({ answer: "a\n\nyeni not", cloze: { extra: "yeni not" } });
});
