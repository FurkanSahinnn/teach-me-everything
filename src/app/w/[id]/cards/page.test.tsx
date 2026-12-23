// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { createFlashcard } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import { createWorkspace } from "@/lib/db/workspaces";
import CardsPage from "./page";

let search = "";
let language = "tr";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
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
