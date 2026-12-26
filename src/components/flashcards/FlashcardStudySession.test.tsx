import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "@/lib/db/schema";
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

it("lets the caller label the card, the way out and the end of the session", () => {
  const props = {
    queue: ["c1"], title: "Bugün", onExit: () => {}, exitLabel: "Back to today",
    cardContext: (current: FlashcardRecord) => <span>from {current.workspaceId}</span>,
    doneActions: <a href="/dashboard">Home</a>,
  };
  const { rerender } = render(<FlashcardStudySession {...props} cards={[card]} />);

  expect(screen.getByText("from ws")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Back to today/ })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();

  rerender(<FlashcardStudySession {...props} queue={[]} cards={[card]} />);
  expect(screen.getByRole("link", { name: "Home" })).toBeInTheDocument();
});

it("shows a blank and fills it in place when revealed", async () => {
  const user = userEvent.setup();
  const cloze: FlashcardRecord = {
    ...card, notePassages: [], question: "Işık bir [...] olarak yayılır.", answer: "dalga",
    cloze: { text: "{{c2::Işık}} bir {{c1::dalga}} olarak yayılır.", index: 1, groupId: "g" },
  };
  render(<FlashcardStudySession queue={["c1"]} cards={[cloze]} title="Fizik" onExit={() => {}} />);
  const sentence = screen.getByRole("heading", { level: 2 });

  expect(sentence).toHaveTextContent("Işık bir [...]blank olarak yayılır.");
  expect(sentence).not.toHaveTextContent("dalga");

  await user.keyboard(" ");

  expect(sentence.querySelector("mark")).toHaveTextContent("dalga");
  expect(sentence).toHaveTextContent("Işık bir dalga olarak yayılır.");
  expect(screen.getByRole("status")).toHaveTextContent("Answer: dalga");
  expect(screen.queryByText("Answer", { selector: "p" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Good/ })).toBeInTheDocument();
});

it("renders math and formatting on both sides, also around a blank in a formula", async () => {
  const user = userEvent.setup();
  const math: FlashcardRecord = { ...card, notePassages: [], question: "**Enerji** nedir?", answer: "$E = mc^2$" };
  const blank: FlashcardRecord = {
    ...card, id: "c2", notePassages: [], question: "$E = [...]$", answer: "mc^2",
    cloze: { text: "$E = {{c1::mc^2}}$", index: 1, groupId: "g" },
  };
  await db.flashcards.bulkPut([math, blank]);
  render(<FlashcardStudySession queue={["c1", "c2"]} cards={[math, blank]} title="Fizik" onExit={() => {}} />);
  const sentence = () => screen.getByRole("heading", { level: 2 });
  expect(sentence().querySelector("strong")).toHaveTextContent("Enerji");

  await user.keyboard(" ");
  expect(document.querySelectorAll(".katex")).toHaveLength(1);
  await user.keyboard("3");

  await waitFor(() => expect(sentence().querySelector(".katex .card-cloze-blank")).not.toBeNull());
  await user.keyboard(" ");
  expect(sentence().querySelector(".katex .card-cloze-answer")).not.toBeNull();
});

it("shows a cloze card's extra note under the revealed sentence only", async () => {
  const user = userEvent.setup();
  const noted: FlashcardRecord = {
    ...card, notePassages: [], question: "Başkent [...]", answer: "Ankara\n\n**1923**'ten beri",
    cloze: { text: "Başkent {{c1::Ankara}}", index: 1, groupId: "g", extra: "**1923**'ten beri" },
  };
  render(<FlashcardStudySession queue={["c1"]} cards={[noted]} title="T" onExit={() => {}} />);
  expect(screen.queryByText("1923")).not.toBeInTheDocument();

  await user.keyboard(" ");

  expect(screen.getByText("1923").tagName).toBe("STRONG");
  expect(screen.getByRole("status").textContent).toBe("Answer: Ankara");
});

it("leads from a revealed card, also a cloze card, back to the source", async () => {
  const user = userEvent.setup();
  await db.sources.put({ id: "s1", workspaceId: "ws", type: "pdf", title: "Optik", ingestStatus: "ready", createdAt: 1, updatedAt: 1 });
  await db.chunks.put({ id: "ck1", sourceId: "s1", workspaceId: "ws", index: 0, text: "Işık dalga olarak yayılır.", tokenCount: 1, createdAt: 1 });
  const plain: FlashcardRecord = { ...card, notePassages: [], sourceId: "s1", chunkId: "ck1" };
  const cloze: FlashcardRecord = { ...plain, id: "c2", cloze: { text: "Işık bir {{c1::dalga}}", index: 1, groupId: "g" } };
  const { rerender } = render(<FlashcardStudySession queue={["c1"]} cards={[plain]} title="Fizik" onExit={() => {}} />);
  await new Promise((done) => setTimeout(done, 20));
  expect(screen.queryByRole("link", { name: "Open in source" })).not.toBeInTheDocument();

  await user.keyboard(" ");
  await user.click(await screen.findByRole("button", { name: "Show passage" }));
  expect(screen.getByText("Işık dalga olarak yayılır.")).toBeInTheDocument();

  rerender(<FlashcardStudySession queue={["c2"]} cards={[cloze]} title="Fizik" onExit={() => {}} />);
  expect(screen.queryByText("Işık dalga olarak yayılır.")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Show answer/ }));
  expect(await screen.findByRole("link", { name: "Open in source" })).toHaveAttribute("href", "/w/ws/read/s1?chunk=ck1");
});
