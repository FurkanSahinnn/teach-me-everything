// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { createClozeCards, createFlashcard } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import { createSource } from "@/lib/db/sources";
import { createWorkspace, updateWorkspace } from "@/lib/db/workspaces";
import CardsPage from "./page";

let search = "";
let language = "tr";
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@/lib/utils/route-params", () => ({ useRouteParams: () => ({ id: "ws" }) }));
vi.mock("@/components/shell/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (tr: string, en: string) => (language === "tr" ? tr : en) }));

beforeEach(async () => {
  await db.delete();
  await db.open();
  await createWorkspace({ id: "ws", name: "Fizik", color: "#000", initials: "F" });
});
afterEach(async () => {
  cleanup();
  search = "";
  language = "tr";
  await db.delete();
});

it("opens the card named in the link", async () => {
  const card = await createFlashcard({ workspaceId: "ws", question: "Linked question", answer: "A", tags: [] });
  search = `card=${card.id}`;
  render(<CardsPage />);
  expect(await screen.findByDisplayValue("Linked question")).toBeInTheDocument();
});

it("finds Turkish dotted and dotless i", async () => {
  await createFlashcard({ workspaceId: "ws", question: "İklim nedir?", answer: "A", tags: [] });
  await createFlashcard({ workspaceId: "ws", question: "Başka", answer: "B", tags: [] });
  const user = userEvent.setup();
  render(<CardsPage />);
  await screen.findByText("Başka");

  await user.type(screen.getByRole("searchbox"), "iklim");
  expect(screen.getByText("İklim nedir?")).toBeInTheDocument();
  expect(screen.queryByText("Başka")).not.toBeInTheDocument();
});

it("lists the English side in English and lets it be edited", async () => {
  language = "en";
  const card = await createFlashcard({ workspaceId: "ws", question: "Soru", answer: "Cevap", questionEn: "Question", answerEn: "Answer", tags: [] });
  const user = userEvent.setup();
  render(<CardsPage />);

  await user.click(await screen.findByText("Question"));
  const answer = await screen.findByDisplayValue("Answer");
  await user.clear(answer);
  await user.type(answer, "Better answer");
  await user.click(screen.getByRole("button", { name: "save" }));

  await waitFor(async () => expect((await db.flashcards.get(card.id))?.answerEn).toBe("Better answer"));
  expect((await db.flashcards.get(card.id))?.answer).toBe("Cevap");
});

it("opens the generation dialog once, with the source named in the link", async () => {
  await createSource({ workspaceId: "ws", type: "pdf", title: "İlk", ingestStatus: "ready" });
  const second = await createSource({ workspaceId: "ws", type: "pdf", title: "İkinci", ingestStatus: "ready" });
  search = `generate=${second.id}`;
  const user = userEvent.setup();
  render(<CardsPage />);

  const select = (await screen.findByRole("combobox", { name: "Kaynak" })) as HTMLSelectElement;
  await waitFor(() => expect(select.value).toBe(second.id));

  await user.click(screen.getByRole("button", { name: "İptal" }));
  await waitFor(() => expect(screen.queryByRole("combobox", { name: "Kaynak" })).not.toBeInTheDocument());
});

it("labels fill-in-the-blank cards and shows the blank", async () => {
  await createClozeCards({ workspaceId: "ws", text: "Başkent {{c1::Ankara}}" });
  render(<CardsPage />);
  expect(await screen.findByText("Başkent [...]")).toBeInTheDocument();
  expect(screen.getByText("Boşluk doldurma")).toBeInTheDocument();
});

it("offers more new cards than the daily limit when the exam needs it", async () => {
  const examDate = new Date(Date.now() + 2 * 86_400_000);
  const day = [examDate.getFullYear(), examDate.getMonth() + 1, examDate.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  await updateWorkspace("ws", { examDate: day });
  for (let i = 0; i < 25; i++) await createFlashcard({ workspaceId: "ws", question: `S${i}`, answer: "C", tags: [] });
  render(<CardsPage />);

  const label = await screen.findByText("Yeni kart");
  await waitFor(() => expect(label.parentElement).toHaveTextContent("25"));
});

it("renders math in the list", async () => {
  await createFlashcard({ workspaceId: "ws", question: "Alan $\\pi r^2$", answer: "**daire**", tags: [] });
  render(<CardsPage />);
  expect(await screen.findByText("daire")).toBeInTheDocument();
  expect(document.querySelector(".katex")).not.toBeNull();
});

it.each([
  ["card", "X"],
  ["generate", "Kapat"],
])("removes ?%s= from the address when its dialog closes, so Back does not reopen it", async (name) => {
  replace.mockClear();
  const source = await createSource({ workspaceId: "ws", type: "pdf", title: "Kaynak", ingestStatus: "ready" });
  const card = await createFlashcard({ workspaceId: "ws", question: "Q", answer: "A", tags: [] });
  search = `deck=d1&${name}=${name === "card" ? card.id : source.id}`;
  const user = userEvent.setup();
  render(<CardsPage />);
  await screen.findByRole("dialog");
  expect(replace).not.toHaveBeenCalled();

  await user.keyboard("{Escape}");

  expect(replace).toHaveBeenCalledWith("/w/ws/cards?deck=d1", { scroll: false });
});

it("offers the Anki import on an empty page and both directions once there are cards", async () => {
  const user = userEvent.setup();
  render(<CardsPage />);
  const button = await screen.findByRole("button", { name: "Anki'den al" });
  await waitFor(() => expect(button).toBeEnabled());
  expect(screen.queryByRole("button", { name: "Anki'ye aktar" })).not.toBeInTheDocument();
  await user.click(button);
  expect(await screen.findByRole("dialog")).toHaveTextContent("Anki");

  await createFlashcard({ workspaceId: "ws", question: "S", answer: "C", tags: [] });
  expect(await screen.findByRole("button", { name: "Anki'ye aktar", hidden: true })).toBeInTheDocument();
});
